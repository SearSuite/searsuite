import { DocNodeRegistry, type DocSelection, type LayoutSnapshot } from '@searsuite/sear-domain-doc';
import { DocTransaction, inputCommand, moveCursorCommand, deleteBackwardCommand, type DocCommandContext } from '../src';
import { RichDocOT, type NodeSchema } from '@searsuite/sear-domain-ot';

function context(parts = ['ABCDE'], selection?: DocSelection): DocCommandContext {
  const head = { path: [0, 0], offset: 0 };
  return {
    pendingDoc: [
      DocNodeRegistry.create({
        type: 'paragraph',
        content: parts.map((text, index) => ({
          id: `text-${index}`,
          type: 'text',
          text,
          attrs: index === 1 ? { textStyle: { bold: true } } : {},
        })),
      }),
    ],
    docSelection: selection ?? { anchor: head, head },
    preferredX: null,
    lastSnapshot: null,
  };
}
function move(state: DocCommandContext, direction: 'left' | 'right' | 'up', shift = false): void {
  const transaction = moveCursorCommand(direction, shift)(new DocTransaction(), state);
  for (const step of transaction.steps) state.docSelection = step.mapSelection(state.docSelection, state.pendingDoc);
}
function insert(state: DocCommandContext, text = 'X'): string {
  const operations = inputCommand(text)(new DocTransaction(), state).steps.flatMap((step) => step.ops);
  const next = RichDocOT.apply(JSON.parse(JSON.stringify({ type: 'doc', content: state.pendingDoc })), operations);
  return next.content?.[0]?.content?.map((node) => ('text' in node ? node.text : '')).join('') ?? '';
}

describe('document navigation editing boundaries', () => {
  it('DOC-021 uses visual arrows and selection edges for measured RTL while preserving logical edits', () => {
    const end = { path: [0, 0], offset: 3 };
    const state = context(['אבג'], { anchor: end, head: end });
    state.lastSnapshot = {
      lines: [
        {
          textNodePath: [0, 0],
          charStartOffset: 0,
          x: 0,
          y: 12,
          height: 12,
          fontAscent: 10,
          cursorXOffsets: [30, 20, 10, 0],
          chars: [...'אבג'].map((char, textNodeOffset) => ({
            char,
            textNodeOffset,
            width: 10,
            height: 12,
            fontAscent: 10,
            bidiLevel: 1,
            bidiParagraphLevel: 1,
          })),
        },
      ],
    };
    move(state, 'right');
    expect(insert(state)).toBe('אבXג');
    state.docSelection = { anchor: { path: [0, 0], offset: 0 }, head: end };
    move(state, 'left');
    expect(insert(state)).toBe('אבגX');
    state.docSelection = { anchor: { path: [0, 0], offset: 0 }, head: end };
    move(state, 'right');
    expect(insert(state)).toBe('Xאבג');
  });
  it.each([false, true])('DOC-003 Left collapses to the ordered selection start (reverse %s)', (reverse) => {
    const start = { path: [0, 0], offset: 0 },
      end = { path: [0, 0], offset: 3 };
    const state = context(['ABCDE'], reverse ? { anchor: end, head: start } : { anchor: start, head: end });
    move(state, 'left');
    expect(insert(state)).toBe('XABCDE');
  });
  it('DOC-003 Right collapses to the ordered selection end and Shift preserves anchor', () => {
    const start = { path: [0, 0], offset: 1 },
      end = { path: [0, 0], offset: 3 };
    const state = context(['ABCDE'], { anchor: end, head: start });
    move(state, 'right');
    expect(insert(state)).toBe('ABCXDE');
    state.docSelection = { anchor: start, head: end };
    move(state, 'left', true);
    expect(state.docSelection).toEqual({ anchor: start, head: { path: [0, 0], offset: 2 } });
  });
  it('DOC-030 formatting boundaries consume no extra arrow step in either direction', () => {
    const state = context(['A', 'BC', 'DE']);
    move(state, 'right');
    move(state, 'right');
    expect(insert(state)).toBe('ABXCDE');
    move(state, 'left');
    move(state, 'left');
    expect(insert(state)).toBe('XABCDE');
  });
  it('DOC-036 Up on the first measured line reaches the document start', () => {
    const position = { path: [0, 0], offset: 3 };
    const state = context(['ABCDE'], { anchor: position, head: position });
    state.lastSnapshot = {
      lines: [
        {
          textNodePath: [0, 0],
          charStartOffset: 0,
          x: 0,
          y: 0,
          height: 20,
          fontAscent: 16,
          chars: [...'ABCDE'].map((char, textNodeOffset) => ({
            char,
            textNodeOffset,
            width: 10,
            height: 20,
            fontAscent: 16,
          })),
        },
      ],
    } satisfies LayoutSnapshot;
    move(state, 'up');
    expect(insert(state)).toBe('XABCDE');
  });
  it('DOC-042 backspace deletes a complete combining grapheme across styled leaves and undo restores all runs', () => {
    const position = { path: [0, 1], offset: 1 };
    const state = context(['A', '\u0301B'], { anchor: position, head: position });
    const before = JSON.parse(JSON.stringify({ type: 'doc', content: state.pendingDoc })) as NodeSchema;
    const operations = deleteBackwardCommand()(new DocTransaction(), state).steps.flatMap((step) => step.ops);
    const next = RichDocOT.apply(JSON.parse(JSON.stringify(before)), operations);
    expect(next.content?.[0]?.content?.map((node) => ('text' in node ? node.text : '')).join('')).toBe('B');
    expect(next.content?.[0]?.content?.find((node) => 'text' in node && node.text === 'B')?.attrs).toEqual({
      textStyle: { bold: true },
    });
    expect(RichDocOT.apply(next, RichDocOT.invert(operations))).toEqual(before);
  });
});
