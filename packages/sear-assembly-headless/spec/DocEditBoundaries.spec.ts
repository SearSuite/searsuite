/** @jest-environment node */
import {
  AddDocSelectionCommand, DeleteDocBackwardCommand, InsertDocSoftBreakCommand, InsertDocTextCommand, PasteDocClipboardCommand,
  ReadDocClipboardSelectionQuery, SelectDocSelectionGroupCommand, SetDocBoldCommand,
  SetDocSelectionCommand, UndoDocCommand,
} from '@searsuite/sear-assembly-doc';
import { ReadDocDocumentQuery, ReadDocSelectionQuery, ReadDocTextQuery } from '@searsuite/sear-assembly-doc-kernel';
import {
  createDocTextSelectionState, docTextPoint, DocNodeRegistry, DocSelectionPointType, DocSelectionType, DocSelectionUpdateMode,
  type DocBlockSelection, type DocTextSelection,
} from '@searsuite/sear-domain-doc';
import { createHeadlessDocEditor } from '../src';

function fixture(values: string[]) {
  const document = values.map(value => DocNodeRegistry.create({
    type: 'paragraph', content: [{ type: 'text', text: value }],
  }));
  const editor = createHeadlessDocEditor({ documentState: { document } });
  const selectBlock = () => {
    const block: DocBlockSelection = { id: 'block', groupId: 'block', type: DocSelectionType.Block, parentPath: [], from: 1, to: 2 };
    const anchor = { type: DocSelectionPointType.Boundary as const, path: [], offset: 1 };
    editor.commands.run(SelectDocSelectionGroupCommand, {
      selections: [block], anchor, head: { ...anchor, offset: 2 }, mode: DocSelectionUpdateMode.Replace,
    });
  };
  const add = (row: number, offset: number) => {
    const point = { path: [row, 0], offset };
    const caret: DocTextSelection = { id: '', groupId: '', type: DocSelectionType.Text, anchor: point, head: point };
    editor.commands.run(AddDocSelectionCommand, { selections: [caret], anchor: docTextPoint(point), head: docTextPoint(point) });
  };
  const select = (row: number) => {
    const head = { path: [row, 0], offset: 0 };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: head, head }) });
  };
  const read = () => editor.queries.run(ReadDocTextQuery, undefined);
  return { editor, selectBlock, select, add, read };
}

it('BUG-1451 never writes into a break when replacing an adjacent run', () => {
  const { editor, read } = fixture(['ABC']);
  try {
    const at = { path: [0, 0], offset: 1 };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: at, head: at }) });
    editor.commands.run(InsertDocSoftBreakCommand, undefined);
    const anchor = { path: [0, 1], offset: 1 }, head = { path: [0, 3], offset: 1 };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor, head }) });
    editor.commands.run(InsertDocTextCommand, { text: 'Q' });
    expect(read()).toBe('A\nQC');
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toBe('A\nBC');
  } finally { editor.destroy(); }
});
it('BUG-1452 maps the second caret along with its paragraph during adjacent joins', () => {
  const { editor, select, add, read } = fixture(['AB','CD','EF']);
  try {
    select(1);
    add(2, 0);
    editor.commands.run(DeleteDocBackwardCommand, undefined);
    expect(editor.queries.run(ReadDocSelectionQuery, undefined).selections).toHaveLength(2);
    editor.commands.run(InsertDocTextCommand, { text: 'Q' });
    expect(read()).toBe('ABQCDQEF');
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toBe('ABCDEF');
  } finally { editor.destroy(); }
});
it('BUG-1458 replaces a closed block at the selected slot', () => {
  const { editor, selectBlock, read } = fixture(['AAA','BBB','CCC']);
  try {
    selectBlock();
    const { data } = editor.queries.run(ReadDocClipboardSelectionQuery, undefined)!;
    editor.commands.run(PasteDocClipboardCommand, { data });
    expect(read()).toBe('AAA\nBBB\nCCC');
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toBe('AAA\nBBB\nCCC');
  } finally { editor.destroy(); }
});
it('BUG-1467 pending marks survive unformatted paste and continued input', () => {
  const { editor, select } = fixture(['']);
  try {
    select(0);
    editor.commands.run(SetDocBoldCommand, { bold: true });
    editor.commands.run(PasteDocClipboardCommand, { data: { formats: { 'text/plain': 'Paste' } } });
    editor.commands.run(InsertDocTextCommand, { text: 'X' });
    const runs = editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content;
    expect(runs.filter(n => Reflect.get(n, 'text'))).toMatchObject([{ text: 'PasteX', attrs: { textStyle: { bold: true } } }]);
  } finally { editor.destroy(); }
});
it('BUG-1473 replaces independent block and text groups with the same input', () => {
  const { editor, selectBlock, add, read } = fixture(['A','B','C']);
  try {
    selectBlock();
    add(2,1);
    editor.commands.run(InsertDocTextCommand, { text: 'X' });
    expect(read()).toBe('A\nX\nCX');
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toBe('A\nB\nC');
  } finally { editor.destroy(); }
});
