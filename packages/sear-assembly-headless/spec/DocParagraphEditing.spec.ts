import { createDocTextSelectionState } from '@searsuite/sear-domain-doc';
/** @jest-environment node */
import {
  SetDocSelectionCommand,
  SetDocParagraphSpacingAfterCommand,
  SetDocLineSpacingCommand,
  ReadDocParagraphStyleQuery,
  DocParagraphStyleObservation,
  UndoDocCommand,
} from '@searsuite/sear-assembly-doc';
import { ReadDocDocumentQuery } from '@searsuite/sear-assembly-doc-kernel';
import { DocNodeRegistry } from '@searsuite/sear-domain-doc';
import { createHeadlessDocEditor } from '../src';

it('retains table header rows as document data without a layout host', () => {
  const document = [
    DocNodeRegistry.create({
      type: 'table',
      content: [
        {
          type: 'tableHeader',
          content: [
            {
              type: 'tableCell',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Header' }] }],
            },
          ],
        },
      ],
    }),
  ];
  const editor = createHeadlessDocEditor({ documentState: { document } });
  try {
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(document);
  } finally {
    editor.destroy();
  }
});

it.each([false, true])(
  'DOC-024 paragraph formatting excludes an end boundary at the following block start (reverse %s)',
  (reverse) => {
    const document = ['AAA', 'BBB', 'CCC'].map((text) =>
      DocNodeRegistry.create({ type: 'paragraph', content: [{ type: 'text', text }] }),
    );
    const editor = createHeadlessDocEditor({ documentState: { document } });
    const start = { path: [0, 0], offset: 0 },
      end = { path: [1, 0], offset: 0 };
    try {
      editor.commands.run(SetDocSelectionCommand, {
        selection: createDocTextSelectionState(reverse ? { anchor: end, head: start } : { anchor: start, head: end }),
      });
      editor.commands.run(SetDocParagraphSpacingAfterCommand, { spacingAfter: 24 });
      expect(
        editor.queries.run(ReadDocDocumentQuery, undefined).document.map((block) => block.attrs['spacingAfter']),
      ).toEqual([24, undefined, undefined]);
      editor.commands.run(UndoDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(document);
    } finally {
      editor.destroy();
    }
  },
);

it('DOC-029 projects paragraph values, mixed selections and undo through headless queries and observations', () => {
  const document = ['AAA', 'BBB'].map((text) =>
    DocNodeRegistry.create({ type: 'paragraph', content: [{ type: 'text', text }] }),
  );
  const editor = createHeadlessDocEditor({ documentState: { document } });
  const published = jest.fn();
  const dispose = editor.observations.subscribe(DocParagraphStyleObservation, published);
  try {
    editor.commands.run(SetDocLineSpacingCommand, { lineSpacing: { mode: 'multiple', value: 2 } });
    editor.commands.run(SetDocParagraphSpacingAfterCommand, { spacingAfter: 24 });
    expect(editor.queries.run(ReadDocParagraphStyleQuery, undefined)).toMatchObject({
      enabled: true,
      lineSpacing: { mode: 'multiple', value: 2 },
      spacingAfter: 24,
      lineSpacingMixed: false,
      spacingAfterMixed: false,
    });
    const next = { path: [1, 0], offset: 1 };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: { path: [0, 0], offset: 0 }, head: next }) });
    expect(editor.queries.run(ReadDocParagraphStyleQuery, undefined)).toMatchObject({
      lineSpacing: null,
      spacingAfter: null,
      lineSpacingMixed: true,
      spacingAfterMixed: true,
    });
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: next, head: next }) });
    expect(editor.queries.run(ReadDocParagraphStyleQuery, undefined)).toMatchObject({
      lineSpacing: null,
      spacingAfter: null,
      lineSpacingMixed: false,
      spacingAfterMixed: false,
    });
    editor.commands.run(UndoDocCommand, undefined);
    expect(published).toHaveBeenCalled();
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].attrs['spacingAfter']).toBeUndefined();
  } finally {
    dispose();
    editor.destroy();
  }
});
