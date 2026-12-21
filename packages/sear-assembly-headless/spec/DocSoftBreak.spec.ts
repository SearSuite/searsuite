import { createDocTextSelectionState } from '@searsuite/sear-domain-doc';
/** @jest-environment node */
import {
  InsertDocSoftBreakCommand,
  SetDocSelectionCommand,
  DeleteDocBackwardCommand,
  InsertDocTextCommand,
  UndoDocCommand,
  RedoDocCommand,
  ReadDocClipboardSelectionQuery,
} from '@searsuite/sear-assembly-doc';
import { ReadDocDocumentQuery, ReadDocTextQuery } from '@searsuite/sear-assembly-doc-kernel';
import { DocClipboardMime, DocNodeRegistry } from '@searsuite/sear-domain-doc';
import { createHeadlessDocEditor } from '../src';

it('DOC-016 keeps inline breaks in one rich paragraph and supports atomic deletion, history and clipboard', () => {
  const document = [
    DocNodeRegistry.create({
      type: 'paragraph',
      attrs: { spacingAfter: 24 },
      content: [{ type: 'text', text: 'AB', attrs: { textStyle: { fontSize: 36, color: 'red' } } }],
    }),
  ];
  const editor = createHeadlessDocEditor({ documentState: { document } });
  const at = (index: number, offset: number) => {
    const position = { path: [0, index], offset };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: position, head: position }) });
  };
  try {
    at(0, 1);
    editor.commands.run(InsertDocSoftBreakCommand, undefined);
    const after = editor.queries.run(ReadDocDocumentQuery, undefined).document;
    expect(after).toHaveLength(1);
    expect(after[0].content.map((node) => node.type)).toContain('softBreak');
    expect(after[0].content.at(-1)).toMatchObject({ text: 'B', attrs: { textStyle: { fontSize: 36, color: 'red' } } });
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('A\nB');
    editor.commands.run(DeleteDocBackwardCommand, undefined);
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('AB');
    editor.commands.run(UndoDocCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(after);
    editor.commands.run(RedoDocCommand, undefined);
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('AB');
    editor.commands.run(UndoDocCommand, undefined);
    const start = { path: [0, 0], offset: 0 },
      end = { path: [0, 3], offset: 1 };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: start, head: end }) });
    expect(editor.queries.run(ReadDocClipboardSelectionQuery, undefined)?.data.formats[DocClipboardMime.Text]).toBe(
      'A\nB',
    );
    at(3, 1);
    editor.commands.run(InsertDocSoftBreakCommand, undefined);
    editor.commands.run(InsertDocSoftBreakCommand, undefined);
    editor.commands.run(InsertDocTextCommand, { text: 'C' });
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('A\nB\n\nC');
  } finally {
    editor.destroy();
  }
});
