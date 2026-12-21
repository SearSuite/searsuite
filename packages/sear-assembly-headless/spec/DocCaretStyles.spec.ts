import { createDocTextSelectionState } from '@searsuite/sear-domain-doc';
/** @jest-environment node */
import {
  SetDocSelectionCommand,
  InsertDocTextCommand,
  UndoDocCommand,
  ToggleDocBoldCommand,
} from '@searsuite/sear-assembly-doc';
import {
  ReadDocInlineStyleQuery,
  DocInlineStyleObservation,
  ReadDocDocumentQuery,
} from '@searsuite/sear-assembly-doc-kernel';
import { DocNodeRegistry } from '@searsuite/sear-domain-doc';
import { createHeadlessDocEditor } from '../src';

it('DOC-008 publishes the insertion run style for collapsed selections, including after edit and undo', () => {
  const document = [
    DocNodeRegistry.create({
      type: 'paragraph',
      content: [
        { type: 'text', text: 'BIG', attrs: { textStyle: { fontSize: 36, bold: true } } },
        { type: 'text', text: ' small', attrs: {} },
      ],
    }),
  ];
  const editor = createHeadlessDocEditor({ documentState: { document } });
  const published = jest.fn();
  const dispose = editor.observations.subscribe(DocInlineStyleObservation, published);
  const move = (child: number, offset: number) => {
    const position = { path: [0, child], offset };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: position, head: position }) });
  };
  try {
    move(0, 1);
    expect(editor.queries.run(ReadDocInlineStyleQuery, undefined)['fontSize']).toEqual({
      enabled: true,
      active: false,
      value: 36,
    });
    expect(editor.queries.run(ReadDocInlineStyleQuery, undefined)['bold'].active).toBe(true);
    editor.commands.run(InsertDocTextCommand, { text: 'X' });
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0]).toMatchObject({
      text: 'BXIG',
      attrs: { textStyle: { fontSize: 36 } },
    });
    editor.commands.run(UndoDocCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(document);
    move(1, 1);
    expect(editor.queries.run(ReadDocInlineStyleQuery, undefined)['fontSize']).toEqual({
      enabled: true,
      active: false,
      value: null,
    });
    expect(published).toHaveBeenCalled();
  } finally {
    dispose();
    editor.destroy();
  }
});

it('DOC-049 toggles pending bold without changing existing text and clears it when the caret moves', () => {
  const document = [DocNodeRegistry.create({ type: 'paragraph', content: [{ type: 'text', text: 'base ' }] })];
  const editor = createHeadlessDocEditor({ documentState: { document } });
  const position = { path: [0, 0], offset: 5 };
  try {
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: position, head: position }) });
    editor.commands.run(ToggleDocBoldCommand, undefined);
    expect(editor.queries.run(ReadDocInlineStyleQuery, undefined)['bold'].active).toBe(true);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(document);
    editor.commands.run(ToggleDocBoldCommand, undefined);
    expect(editor.queries.run(ReadDocInlineStyleQuery, undefined)['bold'].active).toBe(false);
    editor.commands.run(ToggleDocBoldCommand, undefined);
    editor.commands.run(InsertDocTextCommand, { text: 'BOLD' });
    const blocks = editor.queries.run(ReadDocDocumentQuery, undefined).document;
    expect(blocks[0].content[0]).toMatchObject({ text: 'base ' });
    expect(blocks[0].content[1]).toMatchObject({ text: 'BOLD', attrs: { textStyle: { bold: true } } });
    editor.commands.run(UndoDocCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(document);
    const start = { path: [0, 0], offset: 0 };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: start, head: start }) });
    expect(editor.queries.run(ReadDocInlineStyleQuery, undefined)['bold'].active).toBe(false);
    editor.commands.run(InsertDocTextCommand, { text: 'X' });
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0]).toMatchObject({
      text: 'Xbase ',
    });
  } finally {
    editor.destroy();
  }
});
