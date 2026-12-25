/** @jest-environment node */
import {
  DeleteDocBackwardCommand, SplitDocParagraphCommand, InsertDocSoftBreakCommand, SetDocSelectionCommand,
  SetDocTextBlockTypeCommand, ReadDocTextBlockTypeQuery, UndoDocCommand, RedoDocCommand,
  ReadDocClipboardSelectionQuery, PasteDocClipboardCommand,
} from '@searsuite/sear-assembly-doc';
import { ReadDocDocumentQuery, ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import { createDocTextSelectionState, DocHeadingLevel, DocNodeRegistry, HeadingNode } from '@searsuite/sear-domain-doc';
import { createHeadlessDocEditor } from '../src';

function fixture(values = ['Hello', 'World']) {
  const document = values.map((text, index) => DocNodeRegistry.create({
    type: 'paragraph', id: 'block-' + index, attrs: { spacingAfter: 16 },
    content: [{ type: 'text', text, attrs: { textStyle: { color: '#114477', italic: true } } }],
  }));
  const editor = createHeadlessDocEditor({ documentState: { document } });
  const read = () => editor.queries.run(ReadDocDocumentQuery, undefined).document;
  const select = (row: number, offset: number, end = row, last = offset) =>
    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({
        anchor: { path: [row, 0], offset }, head: { path: [end, 0], offset: last },
      }),
    });
  const convert = (level: number) => editor.commands.run(SetDocTextBlockTypeCommand, {
    id: level ? 'heading' + level : 'paragraph',
  });
  return { editor, select, read, convert };
}

it('converts a reverse multi-block range in one history entry without rewriting inline marks', () => {
  const { editor, select, read, convert } = fixture();
  try {
    select(1, 2, 0, 1);
    const before = read();
    const selection = editor.queries.run(ReadDocSelectionQuery, undefined);
    for (let level = 1; level <= 6; level++) {
      convert(level);
      expect(editor.queries.run(ReadDocTextBlockTypeQuery, undefined).current).toBe('heading' + level);
      expect(editor.queries.run(ReadDocSelectionQuery, undefined)).toEqual(selection);
      expect(read()).toEqual(before.map((block) => ({ ...block, type: HeadingNode.nodeType, attrs: { ...block.attrs, level } })));
    }
    convert(0);
    expect(read()).toEqual(before);
    editor.commands.run(UndoDocCommand, undefined);
    const result = read();
    for (const block of result) expect(block.attrs['level']).toBe(DocHeadingLevel.H6);
    editor.commands.run(RedoDocCommand, undefined);
    expect(read()).toEqual(before);
  } finally { editor.destroy(); }
});

it.each([0, 2, 5])('splits a title at %i, retaining its identity with its text', (offset) => {
  const { editor, select, read, convert } = fixture();
  try {
    select(0, offset);
    convert(2);
    const original = read();
    editor.commands.run(SplitDocParagraphCommand, undefined);
    const blocks = read();
    expect(blocks.map((node) => node.type)).toEqual(offset ? ['heading','paragraph','paragraph'] : ['paragraph','heading','paragraph']);
    expect(blocks[offset ? 0 : 1].id).toBe(original[0].id);
    expect(blocks[offset ? 1 : 0].attrs['level']).toBeUndefined();
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(original);
  } finally { editor.destroy(); }
});

it('demotes an empty heading or a heading at its start and preserves semantic breaks', () => {
  const { editor, select, read, convert } = fixture(['', 'World']);
  try {
    select(0, 0);
    convert(1);
    editor.commands.run(SplitDocParagraphCommand, undefined);
    expect(read().map((node) => node.type)).toEqual(['paragraph', 'paragraph']);
    select(1, 0);
    convert(3);
    editor.commands.run(DeleteDocBackwardCommand, undefined);
    expect(read()[1].type).toBe('paragraph');
    convert(5);
    select(1, 2);
    editor.commands.run(InsertDocSoftBreakCommand, undefined);
    expect(read()[1].type).toBe('heading');
    expect(read()[1].content.filter((node) => node.type === 'softBreak')).toHaveLength(1);
  } finally { editor.destroy(); }
});

it('pastes a complete rich heading into an empty paragraph and rejects invalid ranks', () => {
  const { editor, select, read, convert } = fixture(['Hello', '']);
  try {
    select(0, 0, 0, 5);
    convert(4);
    const capture = editor.queries.run(ReadDocClipboardSelectionQuery, undefined)!;
    select(1, 0);
    editor.commands.run(PasteDocClipboardCommand, { data: capture.data });
    expect(read()[1]).toMatchObject({ type: 'heading', attrs: { level: 4 }, content: [{ text: 'Hello', attrs: { textStyle: { italic: true } } }] });
    for (const level of [-1, 0, 7, 1.2, '1', null]) {
      expect(() => DocNodeRegistry.create({ type: 'heading', attrs: { level }, content: [] })).toThrow();
    }
  } finally { editor.destroy(); }
});

it('retains an empty title when inserting an inline break or pasting plain text', () => {
  const { editor, select, read, convert } = fixture(['']);
  try {
    select(0, 0);
    convert(3);
    editor.commands.run(InsertDocSoftBreakCommand, undefined);
    expect(read()[0]).toMatchObject({ type: 'heading', attrs: { level: 3 } });
    editor.commands.run(UndoDocCommand, undefined);
    editor.commands.run(PasteDocClipboardCommand, { data: { formats: { 'text/plain': 'Title' } } });
    expect(read()[0]).toMatchObject({ type: 'heading', attrs: { level: 3 } });
    expect(read()[0].content.map((node) => Reflect.get(node, 'text')).join('')).toBe('Title');
  } finally { editor.destroy(); }
});
