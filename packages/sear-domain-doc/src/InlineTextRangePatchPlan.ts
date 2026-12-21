import { DocNodeRegistry } from './DocNodeRegistry';
import { compareCursor, docPathsEqual, normalizeSelection, type DocCursorPos, type DocTextRange } from './DocTextRange';
import { type RichDocNode } from './RichDocNode';
import { isTextNode } from './RichDocNodeGuards';
import { type TextNode } from './TextNode';

/** Context supplied when patching one selected text-node segment. */
export interface InlineTextRangePatchContext {
  readonly node: TextNode;
  readonly blockIndex: number;
  readonly childIndex: number;
  readonly startOffset: number;
  readonly endOffset: number;
}

/** Patches the attrs for the selected segment of one text node. */
export type InlineTextRangeAttrsPatcher = (
  attrs: Record<string, unknown>,
  context: InlineTextRangePatchContext,
) => Record<string, unknown>;

/** One text-node replacement produced by an inline text range edit. */
export interface InlineTextRangePatch {
  readonly path: number[];
  readonly blockIndex: number;
  readonly childIndex: number;
  readonly oldNode: TextNode;
  readonly replacement: readonly RichDocNode[];
  readonly startOffset: number;
  readonly endOffset: number;
  readonly beforeLength: number;
  readonly selectedLength: number;
  readonly replacementCount: number;
  readonly wholeNode: boolean;
}

/** Builds reusable text-node split/replacement patches for a document selection. */
export function buildInlineTextRangePatchPlan(
  doc: readonly RichDocNode[],
  selection: DocTextRange,
  patchAttrs: InlineTextRangeAttrsPatcher,
): InlineTextRangePatch[] {
  const { start, end } = normalizeSelection(selection);
  if (compareCursor(start, end) === 0) return [];

  const patches: InlineTextRangePatch[] = [];
  function visit(children: readonly RichDocNode[], parent: number[]): void {
    const startIndex = parent.every((part, depth) => start.path[depth] === part) ? start.path[parent.length] ?? 0 : 0;
    const endIndex = parent.every((part, depth) => end.path[depth] === part) ? end.path[parent.length] ?? children.length - 1 : children.length - 1;
    for (let childIndex = Math.min(children.length - 1, endIndex); childIndex >= Math.max(0, startIndex); childIndex--) {
      const child = children[childIndex];
      const path = [...parent, childIndex];
      if (!isTextNode(child)) {
        if (child.content.length) visit(child.content, path);
        continue;
      }
      if (compareCursor({ path, offset: Number.MAX_SAFE_INTEGER }, start) < 0 ||
          compareCursor({ path, offset: 0 }, end) > 0) continue;
      const blockIndex = path[0] ?? 0;
      const text = child.text ?? '';
      const startOffset = docPathsEqual(path, start.path) ? start.offset : 0;
      const endOffset = docPathsEqual(path, end.path) ? end.offset : text.length;
      if (endOffset <= 0 || startOffset >= text.length || startOffset >= endOffset) continue;
      const clampedStart = Math.max(0, startOffset);
      const clampedEnd = Math.min(text.length, endOffset);
      const before = text.slice(0, clampedStart);
      const selected = text.slice(clampedStart, clampedEnd);
      const after = text.slice(clampedEnd);
      const selectedAttrs = patchAttrs(
        { ...child.attrs },
        { node: child, blockIndex, childIndex, startOffset: clampedStart, endOffset: clampedEnd },
      );
      const replacement = [
        before ? createTextNode(before, child.attrs) : null,
        selected ? createTextNode(selected, selectedAttrs) : null,
        after ? createTextNode(after, child.attrs) : null,
      ].filter((node): node is RichDocNode => node !== null);

      patches.push({
        path,
        blockIndex,
        childIndex,
        oldNode: child,
        replacement,
        startOffset: clampedStart,
        endOffset: clampedEnd,
        beforeLength: before.length,
        selectedLength: selected.length,
        replacementCount: replacement.length,
        wholeNode: before.length === 0 && after.length === 0,
      });
    }
  }

  visit(doc, []);
  return patches;
}

/** Applies an inline text range patch plan to an immutable document snapshot. */
export function applyInlineTextRangePatchPlan(
  doc: readonly RichDocNode[],
  patches: readonly InlineTextRangePatch[],
): RichDocNode[] {
  function apply(children: readonly RichDocNode[], parent: number[]): RichDocNode[] {
    const next = [...children];
    for (let index = next.length - 1; index >= 0; index--) {
      const path = [...parent, index];
      const patch = patches.find((candidate) => docPathsEqual(candidate.path, path));
      if (patch) next.splice(index, 1, ...patch.replacement);
      else if (patches.some((candidate) => path.every((part, depth) => candidate.path[depth] === part))) {
        const node = next[index];
        next[index] = DocNodeRegistry.create({ ...node, content: apply(node.content, path) });
      }
    }
    return next;
  }
  return apply(doc, []);
}

/** Repositions a cursor after an inline text range patch plan has been applied. */
export function mapInlineTextRangePatchCursor(
  cursor: DocCursorPos,
  patches: readonly InlineTextRangePatch[],
): DocCursorPos {
  const parent = cursor.path.slice(0, -1), childIndex = cursor.path.at(-1) ?? 0;
  const siblings = patches.filter((patch) => docPathsEqual(patch.path.slice(0, -1), parent));
  const own = siblings.find((patch) => patch.childIndex === childIndex);
  const shift = siblings.filter((patch) => patch.childIndex < childIndex)
    .reduce((total, patch) => total + patch.replacementCount - 1, 0);
  if (!own) return shift ? { ...cursor, path: [...parent, childIndex + shift] } : cursor;
  const baseIndex = own.childIndex + shift;
  if (cursor.offset < own.startOffset && own.beforeLength > 0)
    return { path: [...parent, baseIndex], offset: cursor.offset };
  if (cursor.offset <= own.endOffset && own.selectedLength > 0)
    return { path: [...parent, baseIndex + (own.beforeLength > 0 ? 1 : 0)], offset: cursor.offset - own.startOffset };
  return { path: [...parent, baseIndex + (own.beforeLength > 0 ? 1 : 0) + (own.selectedLength > 0 ? 1 : 0)],
    offset: Math.max(0, cursor.offset - own.endOffset) };
}

function createTextNode(text: string, attrs: Record<string, unknown>): RichDocNode {
  return DocNodeRegistry.create({
    type: DocNodeRegistry.requireDefaultTextType(),
    text,
    attrs: { ...attrs },
  });
}
