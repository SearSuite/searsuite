/** @jest-environment node */
import {
  SelectDocSelectionGroupCommand,
  ReadDocClipboardSelectionQuery, CutDocSelectionCommand, PasteDocClipboardCommand,
  InsertDocTextCommand, SelectAllDocCommand, EditDocListCommand, ListAction, SetDocSelectionCommand, SplitDocParagraphCommand,
  UndoDocCommand, RedoDocCommand, DeleteDocBackwardCommand, MoveDocListItemsCommand,
} from '@searsuite/sear-assembly-doc';
import { ReadDocDocumentQuery, ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import { type DocBlockSelection, type DocBoundarySelectionPoint, DocSelectionPointType, DocSelectionType, DocSelectionUpdateMode, createDocTextSelectionState, DocNodeRegistry } from '@searsuite/sear-domain-doc';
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
  const edit = (action: ListAction) => editor.commands.run(EditDocListCommand, action);
  const caret = (path: number[], offset = 0) => {
    const head = { path, offset };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: head, head }) });
  };
  return { editor, select, read, edit, caret };
}

it('wraps selected blocks and moves entire subtrees while retaining marks and identities', () => {
  const { editor, select, read, edit, caret } = fixture(['A', 'B', 'C', 'D']);
  try {
    select(0, 0, 3, 1);
    const original = read();
    edit(ListAction.Ordered);
    const list = read()[0];
    expect(list.type).toBe('list');
    expect(list.content.map((entry) => entry.content[0])).toEqual(original);
    caret([0, 1, 0, 0]);
    edit(ListAction.Indent);
    const nested = read();
    expect(nested[0].content[0].content[1].content[0].content[0]).toEqual(original[1]);
    caret([0, 0, 0, 0]);
    editor.commands.run(MoveDocListItemsCommand, { boundary: 3 });
    expect(read()[0].content[2]).toEqual(nested[0].content[0]);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(nested);
    editor.commands.run(RedoDocCommand, undefined);
    caret([0, 2, 1, 0, 0, 0]);
    edit(ListAction.Outdent);
    expect(read()[0].content.map((entry) => entry.content[0])).toEqual([original[2], original[3], original[0], original[1]]);
    caret([0, 2, 0, 0]);
    edit(ListAction.Restart);
    expect(read().map((group) => group.content.length)).toEqual([2, 2]);
    expect(read()[1].attrs['start']).toBe(1);
  } finally { editor.destroy(); }
});

it('splits styled runs, exits an empty item and replays once per command', () => {
  const { editor, select, read, edit, caret } = fixture(['Title']);
  try {
    select(0, 0);
    edit(ListAction.Bullet);
    caret([0, 0, 0, 0], 2);
    editor.commands.run(SplitDocParagraphCommand, undefined);
    expect(read()[0].content[1].content[0].content[0]).toMatchObject({ text: 'tle', attrs: { textStyle: { italic: true } } });
    editor.commands.run(DeleteDocBackwardCommand, undefined);
    expect(read()[1].type).toBe('paragraph');
    editor.commands.run(UndoDocCommand, undefined);
    caret([0, 1, 0, 0], 3);
    editor.commands.run(SplitDocParagraphCommand, undefined);
    editor.commands.run(SplitDocParagraphCommand, undefined);
    expect(read().map((block) => block.type)).toEqual(['list', 'paragraph']);
  } finally { editor.destroy(); }
});

it('transfers a child to another parent, prevents cycles and restores the complete subtree on undo', () => {
  const { editor, read, select, edit, caret } = fixture(['A', 'B', 'C', 'D']);
  try {
    select(0, 0, 3, 1);
    edit(ListAction.Bullet);
    caret([0, 3, 0, 0]);
    edit(ListAction.Indent);
    caret([0, 1, 0, 0]);
    edit(ListAction.Indent);
    const original = read();
    caret([0, 0, 0, 0]);
    editor.commands.run(MoveDocListItemsCommand, { boundary: 0, destinationPath: [0, 0, 1] });
    expect(read()).toEqual(original);
    caret([0, 0, 1, 0, 0, 0]);
    editor.commands.run(MoveDocListItemsCommand, { boundary: 1, destinationPath: [0, 1, 1] });
    const moved = read()[0].content;
    expect(moved[0].content).toHaveLength(1);
    expect(moved[1].content[1].content[1]).toEqual(original[0].content[0].content[1].content[0]);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(original);
  } finally { editor.destroy(); }
});

it('preserves a reversed selection across toolbar wrapping, nesting and lifting a sibling range', () => {
  const { editor, select, read, edit } = fixture(['one', 'two', 'three']);
  const range = () => editor.queries.run(ReadDocSelectionQuery, undefined).selections[0];
  try {
    select(2, 4, 0, 1);
    edit(ListAction.Ordered);
    expect(range()).toMatchObject({ anchor: { path: [0, 2, 0, 0], offset: 4 }, head: { path: [0, 0, 0, 0], offset: 1 } });
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({
      anchor: { path: [0, 2, 0, 0], offset: 4 }, head: { path: [0, 1, 0, 0], offset: 1 },
    }) });
    edit(ListAction.Indent);
    expect(read()[0].content[0].content[1].content).toHaveLength(2);
    edit(ListAction.Outdent);
    expect(read()[0].content).toHaveLength(3);
    expect(range()).toMatchObject({ anchor: { path: [0, 2, 0, 0], offset: 4 }, head: { path: [0, 1, 0, 0], offset: 1 } });
  } finally { editor.destroy(); }
});

it('removes the last item into an editable paragraph and restores it on undo', () => {
  const { editor, read, edit, select } = fixture(['only']);
  try {
    select(0, 3);
    edit(ListAction.Bullet);
    const original = read();
    edit(ListAction.Restart);
    expect(read()).toEqual(original);
    edit(ListAction.Delete);
    expect(read()[0]).toMatchObject({ type: 'paragraph', content: [{ type: 'text', text: '' }] });
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(original);
  } finally { editor.destroy(); }
});

it.each([['one'], ['one', 'two']])('clears the entire list with a valid typing position starting at %s', (...values) => {
  const { editor, select, read, edit } = fixture(values);
  try {
    select(0, 0, values.length - 1, 3);
    edit(ListAction.Ordered);
    const before = read();
    editor.commands.run(SelectAllDocCommand, undefined);
    editor.commands.run(DeleteDocBackwardCommand, undefined);
    expect(read()).toMatchObject([{ type: 'paragraph', content: [{ text: '' }] }]);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(before);
    editor.commands.run(RedoDocCommand, undefined);
    editor.commands.run(InsertDocTextCommand, { text: 'ok' });
    expect(read()[0].content[0]).toMatchObject({ text: 'ok' });
  } finally { editor.destroy(); }
});

it('replaces a reverse range across items, retaining both styled edges and following siblings', () => {
  const { editor, select, read, edit } = fixture(['Hello', 'World', 'Next']);
  try {
    select(0, 0, 2, 4);
    edit(ListAction.Bullet);
    const original = read();
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({
      anchor: { path: [0, 1, 0, 0], offset: 2 }, head: { path: [0, 0, 0, 0], offset: 3 },
    }) });
    editor.commands.run(InsertDocTextCommand, { text: '!' });
    expect(read()[0].content).toHaveLength(2);
    expect(read()[0].content[0].content[0].content).toMatchObject([
      { text: 'Hel!' }, { text: 'rld', attrs: { textStyle: { italic: true } } },
    ]);
    expect(read()[0].content[1]).toEqual(original[0].content[2]);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(original);
  } finally { editor.destroy(); }
});

it.each(['', 'tail'])('joins the paragraph after the list with its last item, suffix %p', (suffix) => {
  const { editor, select, read, edit } = fixture(['Hello', 'World', suffix]);
  try {
    select(0, 0, 1, 5);
    edit(ListAction.Ordered);
    const original = read();
    select(1, 0);
    editor.commands.run(DeleteDocBackwardCommand, undefined);
    expect(read()).toHaveLength(1);
    expect(read()[0].content[1].content[0].content.map((leaf) => Reflect.get(leaf, 'text')).join('')).toBe('World' + suffix);
    editor.commands.run(InsertDocTextCommand, { text: '!' });
    expect(read()[0].content[1].content[0].content[0]).toMatchObject({ text: 'World!' });
    editor.commands.run(UndoDocCommand, undefined);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(original);
  } finally { editor.destroy(); }
});

it('replaces a selection with an item break, keeping a single undo boundary', () => {
  const { editor, select, read, edit } = fixture();
  try {
    select(0, 0, 1, 5);
    edit(ListAction.Ordered);
    const original = read();
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({
      anchor: { path: [0, 0, 0, 0], offset: 3 }, head: { path: [0, 1, 0, 0], offset: 1 },
    }) });
    editor.commands.run(SplitDocParagraphCommand, undefined);
    expect(read()[0].content.map((item) => item.content.length)).toEqual([1, 1]);
    expect(read()[0].content.map((item) => item.content[0].content.map((run) => Reflect.get(run, 'text')).join(''))).toEqual(['Hel', 'orld']);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(original);
  } finally { editor.destroy(); }
});

it('cuts nested items as one structured fragment with a plain text fallback and pastes at the cleared caret', () => {
  const { editor, select, read, edit, caret } = fixture(['A', 'B', 'C']);
  try {
    select(0, 0, 2, 1);
    edit(ListAction.Bullet);
    caret([0, 1, 0, 0]);
    edit(ListAction.Indent);
    editor.commands.run(SelectAllDocCommand, undefined);
    const capture = editor.queries.run(ReadDocClipboardSelectionQuery, undefined)!;
    expect(capture?.data.formats['text/plain']).toBe('A\nB\nC');
    editor.commands.run(CutDocSelectionCommand, capture);
    expect(read()).toMatchObject([{ type: 'paragraph', content: [{ text: '' }] }]);
    editor.commands.run(PasteDocClipboardCommand, { data: capture.data });
    expect(read()).toHaveLength(1);
    expect(read()[0].content).toHaveLength(2);
    expect(read()[0].content[0].content[1]).toMatchObject({ type: 'list', content: [{ type: 'listItem' }] });
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()[0].type).toBe('paragraph');
  } finally { editor.destroy(); }
});

it('prunes the final item selected through the grip and undoes the deletion atomically', () => {
  const { editor, select, read, edit } = fixture(['last']);
  try {
    select(0, 0);
    edit(ListAction.Ordered);
    const before = read();
    const anchor: DocBoundarySelectionPoint = { type: DocSelectionPointType.Boundary, path: [0], offset: 0 };
    const block: DocBlockSelection = { id: 'block', groupId: 'block', type: DocSelectionType.Block, parentPath: [0], from: 0, to: 1 };
    editor.commands.run(SelectDocSelectionGroupCommand, {
      selections: [block],
      anchor, head: { ...anchor, offset: 1 }, mode: DocSelectionUpdateMode.Replace,
    });
    editor.commands.run(DeleteDocBackwardCommand, undefined);
    expect(read()).toMatchObject([{ type: 'paragraph', content: [{ text: '' }] }]);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(before);
  } finally { editor.destroy(); }
});

it('exports a parent and its nested flow as ordinary blocks in one reversible move', () => {
  const { editor, read, select, edit, caret } = fixture(['A', 'B', 'C', 'tail']);
  try {
    select(0, 0, 2, 1);
    edit(ListAction.Ordered);
    caret([0, 1, 0, 0]);
    edit(ListAction.Indent);
    const doc = read();
    caret([0, 0, 0, 0]);
    editor.commands.run(MoveDocListItemsCommand, { destinationPath: [], boundary: 2 });
    expect(read()).toEqual([{ ...doc[0], content: [doc[0].content[1]] }, doc[1], ...doc[0].content[0].content]);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(doc);
    editor.commands.run(RedoDocCommand, undefined);
    expect(read()[2]).toEqual(doc[0].content[0].content[0]);
  } finally { editor.destroy(); }
});

it('reparents across lists and maps the target after removing the last source item', () => {
  const { editor, read, select, edit, caret } = fixture(['A', 'body', 'C', 'D']);
  try {
    select(2, 0, 3, 1);
    edit(ListAction.Ordered);
    select(0, 0);
    edit(ListAction.Bullet);
    const doc = read();
    caret([0, 0, 0, 0]);
    editor.commands.run(MoveDocListItemsCommand, { destinationPath: [2], boundary: 1 });
    expect(read()).toEqual([doc[1], { ...doc[2], content: [doc[2].content[0], doc[0].content[0], doc[2].content[1]] }]);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(doc);
    caret([0, 0, 0, 0]);
    editor.commands.run(MoveDocListItemsCommand, { destinationPath: [2, 0], boundary: 0 });
    expect(read()[1].content[0].content[1].content).toEqual(doc[0].content);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(doc);
  } finally { editor.destroy(); }
});

it('BUG-1469 splits before a parent without reparenting its nested list', () => {
  const { editor, select, read, edit, caret } = fixture(['P', 'A']);
  try {
    select(0, 0, 1, 1);
    edit(ListAction.Ordered);
    caret([0, 1, 0, 0]);
    edit(ListAction.Indent);
    caret([0, 0, 0, 0]);
    const before = read();
    editor.commands.run(SplitDocParagraphCommand, undefined);
    expect(read()[0].content[1].content).toMatchObject([{ content: [{ text: 'P' }] }, before[0].content[0].content[1]]);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(before);
  } finally { editor.destroy(); }
});
