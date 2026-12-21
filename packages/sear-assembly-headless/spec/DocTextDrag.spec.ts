import { createDocTextSelectionState } from '@searsuite/sear-domain-doc';
/** @jest-environment node */
import {
  MoveDocTextSelectionCommand,
  SetDocSelectionCommand,
  BeginDocTextDragCommand,
  UpdateDocTextDragCommand,
  EndDocTextDragCommand,
  CancelDocTextDragCommand,
  ReadDocTextDragQuery,
  InsertDocTextCommand,
  UndoDocCommand,
  RedoDocCommand,
} from '@searsuite/sear-assembly-doc';
import { ReadDocDocumentQuery, ReadDocTextQuery } from '@searsuite/sear-assembly-doc-kernel';
import { DocNodeRegistry } from '@searsuite/sear-domain-doc';
import { createHeadlessDocEditor } from '../src';

function fixture() {
  const document = [
    DocNodeRegistry.create({
      id: 'p',
      type: 'paragraph',
      content: [
        { id: 'ab', type: 'text', text: 'AB', attrs: { textStyle: { bold: true } } },
        { id: 'cde', type: 'text', text: 'CDE', attrs: { textStyle: { italic: true } } },
      ],
    }),
  ];
  return { document, editor: createHeadlessDocEditor({ documentState: { document } }) };
}

it('DOC-060 copy drag preserves source text and styles, allocates identities, and creates one reversible history entry', () => {
  const { document, editor } = fixture();
  try {
    const selection = { anchor: { path: [0, 0], offset: 1 }, head: { path: [0, 1], offset: 1 } };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState(selection) });
    const begin = { position: selection.anchor, pointer: { x: 10, y: 0 }, operation: 'copy' as const };
    const update = { target: { path: [0, 1], offset: 3 }, pointer: { x: 50, y: 0 }, operation: 'copy' as const };
    editor.commands.run(BeginDocTextDragCommand, begin);
    editor.commands.run(UpdateDocTextDragCommand, update);
    editor.commands.run(EndDocTextDragCommand, undefined);
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('ABCDEBC');
    const copied = editor.queries.run(ReadDocDocumentQuery, undefined).document;
    expect(copied[0].content.slice(0, 2)).toEqual(document[0].content);
    expect(copied[0].content.at(-2)?.attrs).toEqual({ textStyle: { bold: true } });
    expect(copied[0].content.at(-1)?.attrs).toEqual({ textStyle: { italic: true } });
    expect(new Set(copied[0].content.map(node => node.id)).size).toBe(copied[0].content.length);
    editor.commands.run(UndoDocCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(document);
    editor.commands.run(RedoDocCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(copied);
  } finally { editor.destroy(); }
});

it('DOC-045 moves a rich selection after itself in one history entry and fully restores identities on undo', () => {
  const { document, editor } = fixture();
  try {
    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({ anchor: { path: [0, 0], offset: 0 }, head: { path: [0, 1], offset: 1 } }),
    });
    editor.commands.run(MoveDocTextSelectionCommand, { target: { path: [0, 1], offset: 3 } });
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('DEABC');
    const leaves = editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content;
    expect(leaves.find((node) => Reflect.get(node, 'text') === 'AB')?.attrs).toEqual({ textStyle: { bold: true } });
    expect(leaves.find((node) => Reflect.get(node, 'text') === 'C')?.attrs).toEqual({ textStyle: { italic: true } });
    editor.commands.run(UndoDocCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(document);
    editor.commands.run(RedoDocCommand, undefined);
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('DEABC');
  } finally {
    editor.destroy();
  }
});

it('moves text before itself, ignores a drop inside the source, and cancels stale or escaped gestures', () => {
  const { editor } = fixture();
  try {
    const source = { anchor: { path: [0, 1], offset: 0 }, head: { path: [0, 1], offset: 3 } };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState(source) });
    editor.commands.run(MoveDocTextSelectionCommand, { target: { path: [0, 1], offset: 1 } });
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('ABCDE');
    editor.commands.run(MoveDocTextSelectionCommand, { target: { path: [0, 0], offset: 0 } });
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('CDEAB');
    editor.commands.run(UndoDocCommand, undefined);
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState(source) });
    editor.commands.run(BeginDocTextDragCommand, { position: source.anchor, pointer: { x: 20, y: 10 } });
    editor.commands.run(UpdateDocTextDragCommand, { target: { path: [0, 0], offset: 0 }, pointer: { x: 0, y: 10 } });
    expect(editor.queries.run(ReadDocTextDragQuery, undefined).dragging).toBe(true);
    editor.commands.run(CancelDocTextDragCommand, undefined);
    editor.commands.run(EndDocTextDragCommand, undefined);
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('ABCDE');
    editor.commands.run(BeginDocTextDragCommand, { position: source.anchor, pointer: { x: 20, y: 10 } });
    editor.commands.run(InsertDocTextCommand, { text: 'X' });
    expect(editor.queries.run(ReadDocTextDragQuery, undefined).active).toBe(false);
    editor.commands.run(EndDocTextDragCommand, undefined);
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('ABX');
  } finally {
    editor.destroy();
  }
});
