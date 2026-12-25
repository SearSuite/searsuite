import { docPathsEqual } from '@searsuite/sear-domain-doc';
import {
  RichDocOTActionName,
  type RichDocOTOperation,
  type NodeSchema,
  type UpdateAttrsOTOperation,
} from '@searsuite/sear-domain-ot';
import {
  type DocTextRange,
  type DocSelectionState,
  createDocTextSelectionState,
  getPrimaryDocTextRange,
  type DocCursorPos,
  type RichDocNode,
  type TextNode,
  buildInlineTextRangePatchPlan,
  createInlineTextStyleAttrsPatcher,
  mapInlineTextRangePatchCursor,
  isCollapsed,
  resolveNode,
  type InlineTextRangeAttrsPatcher,
} from '@searsuite/sear-domain-doc';
import { type DocStep } from './DocStep';
import { createDocSelectionOTStep } from './DocSelectionChangeMap';

/** Repositions a cursor after text is inserted into the same text node. */
function mapCursorForInsertText(
  cursor: DocCursorPos,
  insertPath: number[],
  insertOffset: number,
  textLen: number,
): DocCursorPos {
  if (docPathsEqual(cursor.path, insertPath) && cursor.offset >= insertOffset) {
    return { path: cursor.path, offset: cursor.offset + textLen };
  }
  return cursor;
}

/** Repositions a cursor after text is deleted from the same text node. */
function mapCursorForDeleteText(
  cursor: DocCursorPos,
  deletePath: number[],
  deleteOffset: number,
  deleteLen: number,
): DocCursorPos {
  if (docPathsEqual(cursor.path, deletePath)) {
    if (cursor.offset >= deleteOffset + deleteLen) {
      return { path: cursor.path, offset: cursor.offset - deleteLen };
    }
    if (cursor.offset > deleteOffset) {
      return { path: cursor.path, offset: deleteOffset };
    }
  }
  return cursor;
}

/**
 * Builder for rich-document command transactions.
 *
 * Commands append document OT steps and selection mapping metadata here. The
 * caller later applies the steps through the editor pipeline.
 */
export class DocTransaction {
  /** Ordered steps produced by the command. */
  public readonly steps: DocStep[] = [];
  /** Command metadata consumed by the document editor host. */
  public readonly meta: Record<string, unknown> = {};

  /**
   * Appends a prepared document step.
   * @param step - Step to run during transaction application.
   * @returns The current transaction for chaining.
   */
  public addStep(step: DocStep): this {
    this.steps.push(step);
    return this;
  }

  /**
   * Stores command metadata.
   * @param key - Metadata key.
   * @param value - Metadata value.
   * @returns The current transaction for chaining.
   */
  public setMeta(key: string, value: unknown): this {
    this.meta[key] = value;
    return this;
  }

  /**
   * Reads command metadata by key.
   * @param key - Metadata key.
   * @returns The stored value when present.
   */
  public getMeta<T>(key: string): T | undefined {
    return this.meta[key] as T | undefined;
  }

  /**
   * Appends a text insertion step.
   * @param path - Path to the text node.
   * @param offset - String offset where text is inserted.
   * @param text - Text to insert.
   * @returns The current transaction for chaining.
   */
  public insertText(path: number[], offset: number, text: string): this {
    const op: RichDocOTOperation = {
      p: [...path, offset],
      [RichDocOTActionName.StringInsert]: text,
    } as RichDocOTOperation;

    const insertPath = path;
    const insertOffset = offset;
    const textLen = text.length;

    this.addStep({
      ops: [op],
      mapTextRange(sel) {
        return {
          anchor: mapCursorForInsertText(sel.anchor, insertPath, insertOffset, textLen),
          head: mapCursorForInsertText(sel.head, insertPath, insertOffset, textLen),
        };
      },
    });
    return this;
  }

  /**
   * Appends a text deletion step.
   * @param path - Path to the text node.
   * @param offset - String offset where deletion starts.
   * @param text - Exact text expected to be deleted.
   * @returns The current transaction for chaining.
   */
  public deleteText(path: number[], offset: number, text: string): this {
    const op: RichDocOTOperation = {
      p: [...path, offset],
      [RichDocOTActionName.StringDelete]: text,
    } as RichDocOTOperation;

    const deletePath = path;
    const deleteOffset = offset;
    const deleteLen = text.length;

    this.addStep({
      ops: [op],
      mapTextRange(sel) {
        return {
          anchor: mapCursorForDeleteText(sel.anchor, deletePath, deleteOffset, deleteLen),
          head: mapCursorForDeleteText(sel.head, deletePath, deleteOffset, deleteLen),
        };
      },
    });
    return this;
  }

  /**
   * Appends a node insertion step.
   * @param path - Target insertion path.
   * @param node - Node payload to insert.
   * @returns The current transaction for chaining.
   */
  public insertNode(path: number[], node: NodeSchema): this {
    const op: RichDocOTOperation = {
      p: path,
      [RichDocOTActionName.NodeInsert]: node,
    } as RichDocOTOperation;

    this.addStep({
      ops: [op],
      mapTextRange(sel) {
        return sel;
      },
    });
    return this;
  }

  /**
   * Appends a node deletion step.
   * @param path - Path of the node to delete.
   * @param nodeSnapshot - Deleted node payload used for OT inversion.
   * @returns The current transaction for chaining.
   */
  public deleteNode(path: number[], nodeSnapshot: NodeSchema): this {
    const op: RichDocOTOperation = {
      p: path,
      [RichDocOTActionName.NodeDelete]: nodeSnapshot,
    } as RichDocOTOperation;

    this.addStep({
      ops: [op],
      mapTextRange(sel) {
        return sel;
      },
    });
    return this;
  }

  /** Replaces a node in place while preserving logical cursor paths within its unchanged children. */
  public replaceNode(path: number[], previous: NodeSchema, next: NodeSchema): this {
    return this.addStep({
      ops: [{
        p: path,
        [RichDocOTActionName.NodeDelete]: previous,
        [RichDocOTActionName.NodeInsert]: next,
      }],
      mapTextRange: (range) => range,
    });
  }

  /** Moves one node to its final sibling index using the existing reversible node-move OT. */
  public moveNode(path: number[], destination: number): this {
    return this.addStep(createDocSelectionOTStep([{ p: path, [RichDocOTActionName.NodeMove]: [destination] }]));
  }

  /** Appends one attribute update operation and retains its previous value for inversion. */
  public updateAttrs(path: number[], key: string, value: unknown, prev: unknown): this {
    const op: UpdateAttrsOTOperation = {
      p: [...path, key],
      [RichDocOTActionName.UpdateAttrs]: { value, prev },
    };
    this.addStep({
      ops: [op],
      mapTextRange(sel) {
        return sel;
      },
    });
    return this;
  }

  /** Applies one inline text-style property to the selected range using RichDoc OT operations. */
  public setInlineTextStyle(
    doc: RichDocNode[],
    selection: DocTextRange,
    property: string,
    value: unknown | null,
    patchAttrs: InlineTextRangeAttrsPatcher = createInlineTextStyleAttrsPatcher(property, value),
  ): this {
    if (isCollapsed(selection)) {
      const node = resolveNode(doc, selection.head.path);
      if (node && typeof Reflect.get(node, 'text') === 'string') {
        const attrs =
          this.getMeta<Record<string, unknown>>('doc.typingAttrs') ??
          this.getMeta<Record<string, unknown>>('doc.currentTypingAttrs') ??
          node.attrs;
        this.setMeta(
          'doc.typingAttrs',
          patchAttrs(attrs, {
            node: node as TextNode,
            blockIndex: selection.head.path[0],
            childIndex: selection.head.path.at(-1)!,
            startOffset: selection.head.offset,
            endOffset: selection.head.offset,
          }),
        );
        this.setMeta('selectionOnly', true);
      }
      return this;
    }
    const patches = buildInlineTextRangePatchPlan(doc, selection, patchAttrs);
    if (patches.length === 0) return this;

    const operations: RichDocOTOperation[] = [];
    for (const patch of patches) {
      const [firstReplacement, ...remainingReplacement] = patch.replacement;
      const nextTextStyle = firstReplacement?.attrs?.['textStyle'];
      if (
        patch.wholeNode &&
        patch.replacement.length === 1 &&
        value !== null &&
        value !== void 0 &&
        firstReplacement &&
        hasOnlyTextStyleAttrChange(patch.oldNode.attrs, firstReplacement.attrs)
      ) {
        this.updateAttrs(
          patch.path,
          'textStyle',
          nextTextStyle,
          patch.oldNode.attrs['textStyle'],
        );
        continue;
      }

      operations.push({
        p: patch.path,
        [RichDocOTActionName.NodeDelete]: patch.oldNode,
        [RichDocOTActionName.NodeInsert]: firstReplacement,
      } as RichDocOTOperation);
      remainingReplacement.forEach((node, replacementIndex) => {
        operations.push({
          p: [...patch.path.slice(0, -1), patch.childIndex + replacementIndex + 1],
          [RichDocOTActionName.NodeInsert]: node,
        } as RichDocOTOperation);
      });
    }

    if (operations.length > 0) {
      this.addStep({
        ops: operations,
        mapsTextPaths: true,
        mapTextRange(sel) {
          return {
            anchor: mapInlineTextRangePatchCursor(sel.anchor, patches),
            head: mapInlineTextRangePatchCursor(sel.head, patches),
          };
        },
      });
    }
    return this;
  }

  /**
   * Appends a selection-only step.
   * @param sel - Selection that should be active after this transaction.
   * @returns The current transaction for chaining.
   */
  public setTextSelection(sel: DocTextRange): this {
    return this.setSelection(createDocTextSelectionState(sel));
  }

  /** Replaces the complete selection collection. */
  public setSelection(selection: DocSelectionState): this {
    this.addStep({
      ops: [],
      selection,
      mapTextRange(range) {
        return getPrimaryDocTextRange(selection) ?? range;
      },
    });
    return this;
  }
}

function hasOnlyTextStyleAttrChange(
  previousAttrs: Record<string, unknown>,
  nextAttrs: Record<string, unknown>,
): boolean {
  const keys = new Set([...Object.keys(previousAttrs), ...Object.keys(nextAttrs)]);
  keys.delete('textStyle');
  for (const key of keys) {
    if (previousAttrs[key] !== nextAttrs[key]) return false;
  }
  return true;
}
