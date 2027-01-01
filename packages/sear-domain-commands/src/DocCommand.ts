import {
  docCursorToPoint,
  moveDocVisualCursor,
  isCollapsed,
  normalizeSelection,
  createDocTextSelectionState,
  docPathsEqual,
  type DocNodeRegistry,
  docPointToCursor,
  findDocNavigationLine,
  readDocTextFlow,
  docTextFlowOffset,
  docTextFlowPosition,
  resolveNode,
  getTextNodeLength,
  resolveTextContent,
  segmentTextGraphemes,
  segmentTextWords,
  type DocCursorPos,
  type DocTextRange,
  type DocSelectionState,
  type DocSelectionRegistry,
  type LayoutSnapshot,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { replaceSelectedFlow, replaceAcrossTextNodes } from './editing/replaceAcrossTextNodes';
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

/** The visual end of a soft break belongs to the following writable run. */
function writablePosition(state: DocCommandContext, point: DocCursorPos): DocCursorPos {
  const node = resolveNode(state.pendingDoc, point.path);
  if (!node || !state.nodes?.isInlineBreakType(node.type) || point.offset !== getTextNodeLength(state.pendingDoc, point.path))
    return point;
  const path = [...point.path.slice(0, -1), point.path.at(-1)! + 1];
  const next = resolveNode(state.pendingDoc, path);
  return next && state.nodes.isTextType(next.type) && !state.nodes.isInlineBreakType(next.type)
    ? { path, offset: 0 } : point;
}

/**
 * Creates a command that inserts text at the current cursor or replaces a same-node selection.
 * @param text - Text to insert into the rich document.
 * @returns Command that records text OT and collapses the selection after the insert.
 */
export function inputCommand(text: string): DocCommand {
  return function applyTextInputCommand(tr, state) {
    const { textRange, pendingDoc } = state;
    let insertionPoint = writablePosition(state, textRange.head);
    if (!isCollapsed(textRange)) {
      const { start: boundary, end } = normalizeSelection(textRange);
      const start = writablePosition(state, boundary);
      if (replaceSelectedFlow(tr, state, start, end, text)) return tr;
      if (docPathsEqual(start.path, end.path)) {
        const selectedText = resolveTextContent(pendingDoc, start.path).slice(start.offset, end.offset);
        if (selectedText) tr.deleteText(start.path, start.offset, selectedText);
        insertionPoint = start;
      } else {
        replaceAcrossTextNodes(tr, state, start, end, text);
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
      if (replaceSelectedFlow(tr, state, start, end, '')) return tr;
      const sameNode =
        start.path.length === end.path.length && start.path.every((v: number, i: number) => v === end.path[i]);

      if (sameNode) {
        const text = resolveTextContent(pendingDoc, start.path);
        const toDelete = text.slice(start.offset, end.offset);
        if (toDelete.length > 0) {
          tr.deleteText(start.path, start.offset, toDelete);
        }
      } else if (replaceAcrossTextNodes(tr, state, start, end, '')) {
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
          if (docPathsEqual(start.path, end.path)) {
            tr.deleteText(
              start.path,
              start.offset,
              resolveTextContent(pendingDoc, start.path).slice(start.offset, end.offset),
            );
            tr.setTextSelection({ anchor: start, head: start });
          } else {
            replaceAcrossTextNodes(tr, state, start, end, '');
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
    if (head.offset === 0 && !joinDocTextBlocks(tr, pendingDoc, head, state.nodes)) {
      const previous = findAdjacentDocTextPath(pendingDoc, head.path, -1, state.nodes);
      if (previous) replaceAcrossTextNodes(tr, state, {
        path: previous, offset: getTextNodeLength(pendingDoc, previous),
      }, head, '');
    }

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
    const range = { anchor: state.textRange.head, head: target };
    if (isCollapsed(range)) return transaction;
    return deleteBackwardCommand()(transaction, { ...state, textRange: range });
  };
}

/**
 * Creates a command that splits the current paragraph at the cursor.
 * @param lines Text segments separated by paragraph breaks, including empty segments.
 * @returns Command that moves trailing text and nodes into a newly inserted paragraph.
 */
export function splitParagraphCommand(lines?: readonly string[]): DocCommand {
  if (lines && lines.length < 2) return inputCommand(lines[0] ?? '');
  return editAfterSelectionDeletion((tr, state) => {
    splitDocTextBlock(tr, state.pendingDoc, state.textRange.head, state.nodes, state.createNodeId, lines);
    return tr;
  });
}

/** Runs a structural edit at the mapped caret after deleting the range in the same history entry. */
export function editAfterSelectionDeletion(command: DocCommand): DocCommand {
  return (tr, state) => {
    if (isCollapsed(state.textRange)) return command(tr, state);
    const deletion = deleteBackwardCommand()(new DocTransaction(), state);
    if (!deletion.steps.some((step) => step.ops.length)) return tr;
    const { document, selection } = previewDocSelectionDeletion(state.pendingDoc, state.textRange, deletion);
    deletion.steps.forEach((step) => tr.addStep(step));
    return command(tr, {
      ...state, pendingDoc: document, textRange: selection, selectionState: createDocTextSelectionState(selection),
    });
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
