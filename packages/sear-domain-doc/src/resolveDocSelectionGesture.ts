import { docPathsEqual, getTextNodeLength, resolveNode, type DocCursorPos } from './DocTextRange';
import {
  DocSelectionPointType,
  DocSelectionType,
  docTextPoint,
  type BaseDocSelection,
  type DocSelectionPoint,
  type DocTextSelection,
  type DocBlockSelection,
  type DocTextSelectionPoint,
} from './DocSelectionState';
import {
  compareSelectionPoints,
  docSelectionPointPath,
  type DocSelectionRegistry,
  type DocSelectionContext,
} from './DocSelectionRegistry';
import type { RichDocNode } from './RichDocNode';

const identity = { id: '', groupId: '' };

/** Returns the first or last editable text position in a subtree without flattening its text. */
export function findSelectionTextPoint(
  node: RichDocNode,
  path: readonly number[],
  edge: 'start' | 'end',
  context: DocSelectionContext,
): DocTextSelectionPoint | undefined {
  if (context.nodes.isTextType(node.type))
    return docTextPoint({
      path: [...path],
      offset: edge === 'end' ? getTextNodeLength(context.document, [...path]) : 0,
    });
  for (
    let index = edge === 'start' ? 0 : node.content.length - 1;
    index >= 0 && index < node.content.length;
    index += edge === 'start' ? 1 : -1
  ) {
    const point = findSelectionTextPoint(node.content[index], [...path, index], edge, context);
    if (point) return point;
  }
  return undefined;
}

/** Resolves selection gesture endpoints into compact, directed selection contributions. */
export function resolveDocSelectionGesture(
  anchor: DocSelectionPoint,
  head: DocSelectionPoint,
  registry: DocSelectionRegistry,
  context: DocSelectionContext,
): readonly BaseDocSelection[] {
  return resolveIn([], context.document, anchor, head, registry, context);
}

function resolveIn(
  parentPath: readonly number[],
  children: readonly RichDocNode[],
  anchor: DocSelectionPoint,
  head: DocSelectionPoint,
  registry: DocSelectionRegistry,
  context: DocSelectionContext,
): readonly BaseDocSelection[] {
  const depth = parentPath.length;
  const anchorPath = docSelectionPointPath(anchor),
    headPath = docSelectionPointPath(head);
  const a = anchorPath[depth] ?? 0,
    h = headPath[depth] ?? 0;
  if (a === h && children[a]) {
    const node = children[a];
    const path = [...parentPath, a];
    const container = registry.getContainer(node.type);
    if (container) {
      const aScope = container.textScope?.(node, path, anchor);
      const bScope = container.textScope?.(node, path, head);
      if (aScope && bScope && docPathsEqual(aScope, bScope)) {
        const cell = resolveNode(context.document, [...aScope]);
        if (cell) return resolveIn(aScope, cell.content, anchor, head, registry, context);
      }
      const selected = container.resolveRange(node, path, anchor, head, identity);
      if (selected) return [selected];
    }
    if (anchor.type === DocSelectionPointType.Text && head.type === DocSelectionPointType.Text) {
      return [text(anchor, head)];
    }
  }
  const forward = compareSelectionPoints(anchor, head) <= 0;
  const start = forward ? anchor : head,
    end = forward ? head : anchor;
  const startIndex = docSelectionPointPath(start)[depth] ?? 0;
  const endIndex = docSelectionPointPath(end)[depth] ?? 0;
  const items: BaseDocSelection[] = [];
  let textStart: DocTextSelectionPoint | undefined, textEnd: DocTextSelectionPoint | undefined;
  let blockStart: number | undefined;
  const flushText = () => {
    if (textStart && textEnd) items.push(text(textStart, textEnd));
    textStart = textEnd = undefined;
  };
  const flushBlocks = (to: number) => {
    if (blockStart !== undefined) items.push(block(parentPath, blockStart, to));
    blockStart = undefined;
  };
  for (let index = startIndex; index <= Math.min(endIndex, children.length - 1); index++) {
    const node = children[index];
    const path = [...parentPath, index];
    const startHere = index === startIndex && start.type !== DocSelectionPointType.Boundary;
    const endHere = index === endIndex && end.type !== DocSelectionPointType.Boundary;
    if (index === endIndex && end.type === DocSelectionPointType.Boundary && docPathsEqual(end.path, parentPath)) break;
    const container = registry.getContainer(node.type);
    if (container) {
      flushText();
      if (startHere || endHere) {
        flushBlocks(index);
        const first = startHere ? start : container.boundary(node, path, 'start');
        const last = endHere ? end : container.boundary(node, path, 'end');
        if (first && last) {
          const selection = container.resolveRange(
            node,
            path,
            forward ? first : last,
            forward ? last : first,
            identity,
          );
          if (selection) items.push(selection);
        }
      } else blockStart ??= index;
      continue;
    }
    const first =
      startHere && start.type === DocSelectionPointType.Text
        ? start
        : findSelectionTextPoint(node, path, 'start', context);
    const last =
      endHere && end.type === DocSelectionPointType.Text ? end : findSelectionTextPoint(node, path, 'end', context);
    if (first && last) {
      flushBlocks(index);
      textStart ??= first;
      textEnd = last;
    } else {
      flushText();
      blockStart ??= index;
    }
  }
  flushText();
  flushBlocks(Math.min(endIndex + (end.type === DocSelectionPointType.Boundary ? 0 : 1), children.length));
  return forward
    ? items
    : items
        .reverse()
        .map((item) =>
          item.type === DocSelectionType.Text
            ? { ...item, anchor: (item as DocTextSelection).head, head: (item as DocTextSelection).anchor }
            : item,
        );
}

function text(anchor: DocCursorPos, head: DocCursorPos): DocTextSelection {
  const { path: a, offset: ao, affinity: aa } = anchor,
    { path: h, offset: ho, affinity: ha } = head;
  return {
    ...identity,
    type: DocSelectionType.Text,
    anchor: { path: a, offset: ao, ...(aa ? { affinity: aa } : {}) },
    head: { path: h, offset: ho, ...(ha ? { affinity: ha } : {}) },
  };
}

function block(parentPath: readonly number[], from: number, to: number): DocBlockSelection {
  return { ...identity, type: DocSelectionType.Block, parentPath, from, to };
}

/** Resolves a logical boundary to the nearest available editable caret. */
export function resolveSelectionCaret(
  point: DocSelectionPoint,
  context: DocSelectionContext,
): DocCursorPos | undefined {
  if (point.type === DocSelectionPointType.Text) return point;
  const path = docSelectionPointPath(point);
  const node = resolveNode(context.document, [...path]);
  if (node) return findSelectionTextPoint(node, path, 'start', context);
  const previous = path.slice();
  previous[previous.length - 1]--;
  const before = resolveNode(context.document, previous);
  return (before && findSelectionTextPoint(before, previous, 'end', context)) || undefined;
}
