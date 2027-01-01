import {
  segmentTextWords,
  readDocTextFlow,
  docTextFlowOffset,
  docTextFlowPosition,
  docCursorToPoint,
  docPointToCursor,
  findDocNavigationLine,
  getCharTextOffset,
  resolveTextContent,
  type DocCursorPos,
} from '@searsuite/sear-domain-doc';
import { DocCursorDirection, type DocCommandContext } from '../DocCommand';
import { DocNavigationGranularity, type DocNavigationIntent } from '../DocEditingIntent';
import { findDocTextPath, findAdjacentDocTextPath } from '../editing/findDocTextPath';

/** Resolves semantic boundaries using logical text or optional host-supplied geometry. */
export function resolveDocBoundary(state: DocCommandContext, intent: DocNavigationIntent): DocCursorPos | null {
  const { head } = state.textRange;
  const backward = intent.direction === DocCursorDirection.Left || intent.direction === DocCursorDirection.Up;
  const granularity = intent.granularity ?? DocNavigationGranularity.Grapheme;
  if (granularity === DocNavigationGranularity.Grapheme) return null;
  if (granularity === DocNavigationGranularity.Document) {
    const path = findDocTextPath(state.pendingDoc, backward ? 'first' : 'last', state.nodes);
    return path ? { path, offset: backward ? 0 : resolveTextContent(state.pendingDoc, path).length } : head;
  }
  const flow = readDocTextFlow(state.pendingDoc, head, state.nodes);
  const offset = flow ? docTextFlowOffset(flow, head) : null;
  if (granularity === DocNavigationGranularity.Word && flow && offset !== null) {
    const segments = segmentTextWords(flow.text);
    const word = backward
      ? segments.filter((segment) => segment.start < offset && segment.word).at(-1)
      : segments.find((segment) => segment.end > offset && segment.word);
    if (word) return docTextFlowPosition(flow, backward ? word.start : word.end, backward ? 'forward' : 'backward');
    return docTextFlowPosition(flow, backward ? 0 : flow.text.length);
  }
  if (granularity === DocNavigationGranularity.Paragraph && flow && offset !== null) {
    const edge = backward ? 0 : flow.text.length;
    if (offset !== edge) return docTextFlowPosition(flow, edge);
    const adjacent = findAdjacentDocTextPath(state.pendingDoc, head.path, backward ? -1 : 1, state.nodes);
    if (!adjacent) return head;
    const next = readDocTextFlow(state.pendingDoc, { path: adjacent, offset: 0 }, state.nodes);
    return next ? docTextFlowPosition(next, backward ? 0 : next.text.length) : head;
  }
  const snapshot = state.lastSnapshot;
  if (!snapshot?.lines.length) {
    if (granularity === DocNavigationGranularity.Line && flow)
      return docTextFlowPosition(flow, backward ? 0 : flow.text.length);
    return head;
  }
  const point = docCursorToPoint(head, snapshot);
  if (granularity === DocNavigationGranularity.Page) {
    if (!intent.pageHeight || intent.pageHeight <= 0) return head;
    return docPointToCursor(state.preferredX ?? point.x, point.y + (backward ? -1 : 1) * intent.pageHeight, snapshot);
  }
  if (granularity === DocNavigationGranularity.Line) {
    const current = snapshot.lines[findDocNavigationLine(head, snapshot)];
    const paragraph = current.textNodePath.slice(0, -1);
    const fragments = snapshot.lines.filter((line) => line.y === current.y &&
      line.textNodePath.length === current.textNodePath.length &&
      paragraph.every((part, index) => line.textNodePath[index] === part));
    const edge = backward ? fragments[0] : fragments.at(-1)!;
    return {
      path: [...edge.textNodePath], offset: getCharTextOffset(edge, backward ? 0 : edge.chars.length),
      ...(backward && edge.charStartOffset > 0 ? { affinity: 'downstream' as const } : {}),
    };
  }
  return head;
}
