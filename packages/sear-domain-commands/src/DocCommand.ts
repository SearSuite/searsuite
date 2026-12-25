import {
  docCursorToPoint,
  moveDocVisualCursor,
  isCollapsed,
  normalizeSelection,
  DocNodeRegistry,
  docPointToCursor,
  findDocNavigationLine,
  readDocTextFlow,
  docTextFlowOffset,
  docTextFlowPosition,
  resolveNode,
  segmentTextGraphemes,
  segmentTextWords,
  type DocCursorPos,
  type DocTextRange,
  type DocSelectionState,
  type DocSelectionRegistry,
  type LayoutSnapshot,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { type NodeSchema } from '@searsuite/sear-domain-ot';
import {
  DocNavigationGranularity,
  DocDeleteDirection,
  type DocDeleteIntent,
  type DocNavigationIntent,
} from './DocEditingIntent';
import { resolveDocBoundary } from './navigation/resolveDocBoundary';
import { DocTransaction } from './DocTransaction';
import { findDocTextPath, findAdjacentDocTextPath } from './editing/findDocTextPath';
import { joinDocTextBlocks } from './editing/joinDocTextBlocks';
import { previewDocSelectionDeletion } from './editing/previewDocSelectionDeletion';
import { splitDocTextBlock } from './editing/splitDocTextBlock';

/** Runtime state available while a rich-document command builds a transaction. */
export interface DocCommandContext {
  /** Pending document tree used for reads before the transaction is committed. */
  pendingDoc: RichDocNode[];
  /** Editor-local schema definitions used when creating new blocks and text. */
  nodes?: DocNodeRegistry;
  /** Current document selection before the command applies. */
  textRange: DocTextRange;
  /** Full selection state for commands that operate across containers. */
  selectionState?: DocSelectionState;
  selectionRegistry?: DocSelectionRegistry;
  /** Preferred horizontal position used by repeated vertical cursor navigation. */
  preferredX: number | null;
  /** Last measured layout snapshot, required for vertical cursor movement. */
  lastSnapshot: LayoutSnapshot | null;
  /** Editor-local identity source for nodes created by a structural edit. */
  createNodeId?: () => string;
}

/** Rich-document command that appends steps to a transaction. */
export type DocCommand = (tr: DocTransaction, state: DocCommandContext) => DocTransaction;

/** Cardinal directions accepted by rich-document cursor navigation commands. */
export const DocCursorDirection = {
  Up: 'up',
  Down: 'down',
  Left: 'left',
  Right: 'right',
} as const;

/** Union of cursor directions accepted by rich-document navigation. */
export type DocCursorDirection = (typeof DocCursorDirection)[keyof typeof DocCursorDirection];

// ---------------------------------------------------------------------------
// Position helpers for document transaction planning
// ---------------------------------------------------------------------------

/** Replaces a selection spanning text nodes while retaining content after its end. */
function replaceAcrossTextNodes(
  tr: DocTransaction,
  doc: RichDocNode[],
  start: DocCursorPos,
  end: DocCursorPos,
  replacement: string,
  nodes?: DocNodeRegistry,
): boolean {
  const startBlockPath = start.path.slice(0, -1);
  const endBlockPath = end.path.slice(0, -1);
  const parentPath = startBlockPath.slice(0, -1);
  if (
    startBlockPath.length !== endBlockPath.length ||
    !parentPath.every((value, index) => value === endBlockPath[index])
  )
    return false;
  const startParagraphIndex = startBlockPath.at(-1)!;
  const endParagraphIndex = endBlockPath.at(-1)!;
  const startNodeIndex = start.path.at(-1)!;
  const endNodeIndex = end.path.at(-1)!;
  const siblings = parentPath.length ? resolveNode(doc, parentPath)?.content : doc;
  const startParagraph = siblings?.[startParagraphIndex];
  const endParagraph = siblings?.[endParagraphIndex];
  const startContent = startParagraph?.content;
  const endContent = endParagraph?.content;
  const registry = nodes ?? DocNodeRegistry;
  if (
    !startContent ||
    !endContent ||
    !startParagraph ||
    !endParagraph ||
    !registry.isBlockType(startParagraph.type) ||
    !registry.isBlockType(endParagraph.type)
  )
    return false;
  const startNode = startContent[startNodeIndex];
  const endNode = endContent[endNodeIndex];
  if (!startNode || !endNode || !registry.isTextType(startNode.type) || !registry.isTextType(endNode.type))
    return false;

  const trailingNodes: NodeSchema[] = [];
  const endText = resolveTextContent(doc, end.path).slice(end.offset);
  if (endText) trailingNodes.push({ ...endNode, text: endText } as NodeSchema);
  trailingNodes.push(...endContent.slice(endNodeIndex + 1));

  const selectedStartText = resolveTextContent(doc, start.path).slice(start.offset);
  if (selectedStartText) tr.deleteText(start.path, start.offset, selectedStartText);
  for (let index = startContent.length - 1; index > startNodeIndex; index--) {
    tr.deleteNode([...startBlockPath, index], startContent[index]);
  }
  for (let index = endParagraphIndex; index > startParagraphIndex; index--) {
    tr.deleteNode([...parentPath, index], siblings![index]);
  }
  if (replacement) tr.insertText(start.path, start.offset, replacement);
  trailingNodes.forEach((node, index) => {
    tr.insertNode([...startBlockPath, startNodeIndex + 1 + index], node);
  });
  const cursor = { path: [...start.path], offset: start.offset + replacement.length };
  tr.setTextSelection({ anchor: cursor, head: cursor });
  return true;
}

/** Resolves the plain text content at a rich-document text-node path. */
function resolveTextContent(doc: RichDocNode[], path: number[]): string {
  let content: readonly RichDocNode[] | undefined = doc;
  let node: RichDocNode | undefined;
  for (const idx of path) {
    node = content?.[idx];
    if (!node) return '';
    content = Array.isArray(node.content) ? node.content : void 0;
  }
  const text = node && typeof node === 'object' ? Reflect.get(node, 'text') : undefined;
  return typeof text === 'string' ? text : '';
}

/** Returns the text length at a rich-document text-node path. */
function getTextNodeLength(doc: RichDocNode[], path: number[]): number {
  return resolveTextContent(doc, path).length;
}

/**
 * Creates a command that inserts text at the current cursor or replaces a same-node selection.
 * @param text - Text to insert into the rich document.
 * @returns Command that records text OT and collapses the selection after the insert.
 */
export function inputCommand(text: string): DocCommand {
  return function applyTextInputCommand(tr, state) {
    const { textRange, pendingDoc } = state;
    let insertionPoint = textRange.head;
    if (!isCollapsed(textRange)) {
      const { start, end } = normalizeSelection(textRange);
      const sameNode =
        start.path.length === end.path.length && start.path.every((value, index) => value === end.path[index]);
      if (sameNode) {
        const selectedText = resolveTextContent(pendingDoc, start.path).slice(start.offset, end.offset);
        if (selectedText) tr.deleteText(start.path, start.offset, selectedText);
        insertionPoint = start;
      } else if (replaceAcrossTextNodes(tr, pendingDoc, start, end, text, state.nodes)) {
        return tr;
      }
    }
    tr.insertText(insertionPoint.path, insertionPoint.offset, text);
    const newCursor: DocCursorPos = {
      path: insertionPoint.path,
      offset: insertionPoint.offset + text.length,
    };
    tr.setTextSelection({ anchor: newCursor, head: newCursor });
    return tr;
  };
}

/**
 * Creates a command for Backspace behavior.
 * @returns Command that deletes a selection, deletes the previous character, or merges with the previous paragraph.
 */
export function deleteBackwardCommand(): DocCommand {
  return function applyDeleteBackwardCommand(tr, state) {
    const { textRange, pendingDoc } = state;
    const { head } = textRange;

    if (!isCollapsed(textRange)) {
      const { start, end } = normalizeSelection(textRange);
      const sameNode =
        start.path.length === end.path.length && start.path.every((v: number, i: number) => v === end.path[i]);

      if (sameNode) {
        const text = resolveTextContent(pendingDoc, start.path);
        const toDelete = text.slice(start.offset, end.offset);
        if (toDelete.length > 0) {
          tr.deleteText(start.path, start.offset, toDelete);
        }
      } else if (replaceAcrossTextNodes(tr, pendingDoc, start, end, '', state.nodes)) {
        return tr;
      }
      tr.setTextSelection({ anchor: start, head: start });
      return tr;
    }

    const flow = readDocTextFlow(pendingDoc, head, state.nodes);
    const offset = flow ? docTextFlowOffset(flow, head) : null;
    if (flow && offset !== null && offset > 0) {
      const range = segmentTextGraphemes(flow.text).find(({ start, end }) => start < offset && offset <= end);
      if (range) {
        const start = docTextFlowPosition(flow, range.start, 'forward');
        const end = docTextFlowPosition(flow, offset, 'backward');
        if (start && end) {
          if (start.path.every((value, index) => value === end.path[index])) {
            tr.deleteText(
              start.path,
              start.offset,
              resolveTextContent(pendingDoc, start.path).slice(start.offset, end.offset),
            );
            tr.setTextSelection({ anchor: start, head: start });
          } else {
            replaceAcrossTextNodes(tr, pendingDoc, start, end, '', state.nodes);
          }
        }
      }
      return tr;
    }

    if (offset === 0 && state.nodes) {
      const path = head.path.slice(0, -1);
      const source = resolveNode(pendingDoc, path);
      if (source && state.nodes.textBlock(source.type)?.exitOnBackspace)
        return tr.replaceNode(path, source, state.nodes.convertTextBlock(source, state.nodes.requireDefaultBlockType()));
    }
    if (head.offset === 0) joinDocTextBlocks(tr, pendingDoc, head, state.nodes);

    return tr;
  };
}

/** Deletes an existing selection or the semantic range in the requested logical direction. */
export function deleteContentCommand(intent: DocDeleteIntent): DocCommand {
  return function applyDeleteContentCommand(transaction, state) {
    if (!isCollapsed(state.textRange)) return deleteBackwardCommand()(transaction, state);
    if (
      intent.direction === DocDeleteDirection.Backward &&
      (!intent.granularity || intent.granularity === DocNavigationGranularity.Grapheme)
    ) {
      return deleteBackwardCommand()(transaction, state);
    }
    const direction =
      intent.direction === DocDeleteDirection.Backward ? DocCursorDirection.Left : DocCursorDirection.Right;
    const target =
      resolveDocBoundary(state, { direction, granularity: intent.granularity ?? DocNavigationGranularity.Grapheme }) ??
      computeArrowMove(direction, state);
    return deleteBackwardCommand()(transaction, {
      ...state,
      textRange: { anchor: state.textRange.head, head: target },
    });
  };
}

/**
 * Creates a command that splits the current paragraph at the cursor.
 * @param lines Text segments separated by paragraph breaks, including empty segments.
 * @returns Command that moves trailing text and nodes into a newly inserted paragraph.
 */
export function splitParagraphCommand(lines?: readonly string[]): DocCommand {
  if (lines && lines.length < 2) return inputCommand(lines[0] ?? '');
  return function applySplitParagraphCommand(tr, state) {
    let document = state.pendingDoc;
    let position = state.textRange.head;
    if (!isCollapsed(state.textRange)) {
      const deletion = deleteBackwardCommand()(new DocTransaction(), state);
      const preview = previewDocSelectionDeletion(document, state.textRange, deletion);
      deletion.steps.forEach((step) => tr.addStep(step));
      document = preview.document;
      position = preview.selection.head;
    }
    splitDocTextBlock(tr, document, position, state.nodes, state.createNodeId, lines);
    return tr;
  };
}

/**
 * Creates a command that selects the complete rich document.
 * @returns Selection-only command spanning the first text node to the last text node.
 */
export function selectAllCommand(): DocCommand {
  return function applySelectAllCommand(tr, state) {
    const doc = state.pendingDoc;
    if (doc.length === 0) return tr;

    const firstPath = findDocTextPath(doc, 'first', state.nodes);
    if (!firstPath) return tr;
    const anchor: DocCursorPos = { path: firstPath, offset: 0 };
    const lastPath = findDocTextPath(doc, 'last', state.nodes)!;
    const lastOffset = getTextNodeLength(doc, lastPath);
    const head: DocCursorPos = { path: lastPath, offset: lastOffset };

    tr.setTextSelection({ anchor, head });
    tr.setMeta('selectionOnly', true);

    return tr;
  };
}

/** Selects the complete logical word or text block containing a hit-tested position. */
export function selectTextUnitCommand(
  position: DocCursorPos,
  granularity: typeof DocNavigationGranularity.Word | typeof DocNavigationGranularity.Paragraph,
): DocCommand {
  return function applySelectTextUnitCommand(transaction, state) {
    const flow = readDocTextFlow(state.pendingDoc, position, state.nodes);
    const offset = flow ? docTextFlowOffset(flow, position) : null;
    if (!flow || offset === null) return transaction;
    const words = granularity === DocNavigationGranularity.Word ? segmentTextWords(flow.text) : [];
    const word = words.find((range) => range.start <= offset && offset < range.end) ?? words.at(-1);
    const anchor = docTextFlowPosition(flow, word?.start ?? 0, 'forward');
    const head = docTextFlowPosition(flow, word?.end ?? flow.text.length, 'backward');
    if (anchor && head) transaction.setTextSelection({ anchor, head });
    transaction.setMeta('selectionOnly', true);
    return transaction;
  };
}

/**
 * Creates a command for arrow-key cursor movement.
 * @param direction - Navigation direction.
 * @param shiftKey - Whether the movement should extend selection.
 * @param options - Semantic granularity and optional host viewport measurement.
 * @returns Selection-only command with the computed cursor or range.
 */
export function moveCursorCommand(
  direction: DocCursorDirection,
  shiftKey: boolean,
  options: Pick<DocNavigationIntent, 'granularity' | 'pageHeight'> = {},
): DocCommand {
  return function applyMoveCursorCommand(tr, state) {
    const range = normalizeSelection(state.textRange);
    const collapse =
      (options.granularity === undefined || options.granularity === DocNavigationGranularity.Grapheme) &&
      !shiftKey &&
      !isCollapsed(state.textRange) &&
      (direction === DocCursorDirection.Left || direction === DocCursorDirection.Right);
    const newHead = collapse
      ? collapseVisualSelection(state, direction) ?? (direction === DocCursorDirection.Left ? range.start : range.end)
      : resolveDocBoundary(state, { direction, ...options }) ?? computeArrowMove(direction, state);
    const newSel: DocTextRange = shiftKey
      ? { anchor: state.textRange.anchor, head: newHead }
      : { anchor: newHead, head: newHead };

    if (
      (direction === DocCursorDirection.Up || direction === DocCursorDirection.Down) &&
      (options.granularity === undefined ||
        options.granularity === DocNavigationGranularity.Grapheme ||
        options.granularity === DocNavigationGranularity.Page)
    ) {
      const snapshot = state.lastSnapshot;
      if (snapshot && snapshot.lines.length > 0) {
        const cursorPt = docCursorToPoint(state.textRange.head, snapshot);
        const preferredX = state.preferredX ?? cursorPt.x;
        tr.setMeta('preferredX', preferredX);
      }
    }

    tr.setTextSelection(newSel);
    tr.setMeta('selectionOnly', true);

    return tr;
  };
}

/** Chooses the visual edge of a measured bidirectional selection. */
function collapseVisualSelection(state: DocCommandContext, direction: DocCursorDirection): DocCursorPos | null {
  const snapshot = state.lastSnapshot;
  if (!snapshot) return null;
  const { anchor, head } = state.textRange;
  const lines = [anchor, head].map((pos) => snapshot.lines[findDocNavigationLine(pos, snapshot)]);
  if (!lines.some((line) => line?.chars.some((char) => char.bidiLevel !== undefined))) return null;
  const a = docCursorToPoint(anchor, snapshot),
    b = docCursorToPoint(head, snapshot);
  if (a.y !== b.y) return null;
  return direction === DocCursorDirection.Left ? (a.x <= b.x ? anchor : head) : a.x >= b.x ? anchor : head;
}

/** Computes the next cursor position for one arrow-key navigation step. */
function computeArrowMove(direction: DocCursorDirection, state: DocCommandContext): DocCursorPos {
  const { head } = state.textRange;
  const doc = state.pendingDoc;

  if (direction === DocCursorDirection.Left || direction === DocCursorDirection.Right) {
    const backward = direction === DocCursorDirection.Left;
    const visual = state.lastSnapshot && moveDocVisualCursor(head, state.lastSnapshot, backward ? -1 : 1);
    if (visual) return visual;
    const flow = readDocTextFlow(doc, head, state.nodes);
    const offset = flow ? docTextFlowOffset(flow, head) : null;
    if (flow && offset !== null) {
      const range = segmentTextGraphemes(flow.text).find(({ start, end }) =>
        backward ? start < offset && offset <= end : start <= offset && offset < end,
      );
      if (range)
        return docTextFlowPosition(flow, backward ? range.start : range.end, backward ? 'forward' : 'backward') ?? head;
    }
    const adjacent = findAdjacentDocTextPath(doc, head.path, backward ? -1 : 1, state.nodes);
    return adjacent ? { path: adjacent, offset: backward ? getTextNodeLength(doc, adjacent) : 0 } : head;
  }

  const snapshot = state.lastSnapshot;
  if (!snapshot || snapshot.lines.length === 0) {
    return head;
  }

  const cursorPt = docCursorToPoint(head, snapshot);
  const targetX = state.preferredX ?? cursorPt.x;
  const lineIdx = findDocNavigationLine(head, snapshot);

  const currentY = snapshot.lines[lineIdx].y;
  if (direction === DocCursorDirection.Up) {
    const previous = snapshot.lines.slice(0, lineIdx).reverse().find(line => line.y < currentY && line.editable !== false);
    if (!previous) {
      const path = findDocTextPath(doc, 'first', state.nodes);
      return path ? { path, offset: 0 } : head;
    }
    return docPointToCursor(targetX, previous.y, snapshot);
  }

  const next = snapshot.lines.slice(lineIdx + 1).find(line => line.y > currentY && line.editable !== false);
  return next ? docPointToCursor(targetX, next.y, snapshot) : head;
}
