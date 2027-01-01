import {
  createDocTextSelectionState, DocSelectionPointType, DocSelectionType,
  DocTableSelectionMode, DocTableNodeType, paraText, resolveDocTableGrid,
} from '@searsuite/sear-domain-doc';
import { createDocKernelEditor } from '@searsuite/sear-assembly-doc-kernel';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import { DocClipboardCodecRegistry } from '@searsuite/sear-assembly-doc';
/** @jest-environment node */
import {
  CutDocSelectionCommand,
  PasteDocClipboardCommand,
  ReadDocClipboardSelectionQuery,
  SelectAllDocCommand,
  SetDocSelectionCommand,
  InsertDocTextCommand,
  UndoDocCommand,
  RedoDocCommand,
} from '@searsuite/sear-assembly-doc';
import { ReadDocTextQuery, ReadDocDocumentQuery } from '@searsuite/sear-assembly-doc-kernel';
import { DocClipboardMime, DocNodeRegistry } from '@searsuite/sear-domain-doc';
import { createHeadlessDocEditor } from '../src';

function documentOf(text: string) {
  return [
    DocNodeRegistry.create({
      id: 'block',
      type: 'paragraph',
      attrs: { spacingAfter: 12 },
      content: [{ id: 'text', type: 'text', text, attrs: { textStyle: { color: 'red' } } }],
    }),
  ];
}

it('DOC-056 full replacement retains source paragraph formatting and restores destination formatting on undo', () => {
  const original = documentOf('ORIGINAL');
  const editor = createHeadlessDocEditor({ documentState: { document: original } });
  const paragraphAttrs = { lineSpacing: { mode: 'multiple', value: 2 }, spacingAfter: 24 };
  const formats = { [DocClipboardMime.Fragment]: JSON.stringify({
    kind: 'searsuite.doc-fragment', version: 1,
    blocks: ['AAA', 'BBB', 'CCC'].map(text => ({
      type: 'paragraph', attrs: paragraphAttrs, content: [{ type: 'text', text }],
    })),
  }) };
  try {
    editor.commands.run(SelectAllDocCommand, undefined);
    editor.commands.run(PasteDocClipboardCommand, { data: { formats } });
    const pasted = editor.queries.run(ReadDocDocumentQuery, undefined).document;
    expect(pasted).toHaveLength(3);
    for (const block of pasted) expect(block.attrs).toMatchObject(paragraphAttrs);
    editor.commands.run(UndoDocCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(original);
    editor.commands.run(RedoDocCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(pasted);
  } finally { editor.destroy(); }
});

it('DOC-056 inline paste preserves an occupied destination paragraph formatting', () => {
  const editor = createHeadlessDocEditor({ documentState: { document: documentOf('ORIGINAL') } });
  try {
    const position = { path: [0, 0], offset: 3 };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: position, head: position }) });
    editor.commands.run(PasteDocClipboardCommand, { data: { formats: {
      [DocClipboardMime.Fragment]: JSON.stringify({ kind: 'searsuite.doc-fragment', version: 1,
        blocks: [{ type: 'paragraph', attrs: { spacingAfter: 24 }, content: [{ type: 'text', text: 'X' }] }],
      }),
    } } });
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('ORIXGINAL');
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].attrs).toEqual({ spacingAfter: 12 });
  } finally { editor.destroy(); }
});

it('DOC-009 reads detached clipboard formats without mutating the document', () => {
  const editor = createHeadlessDocEditor({ documentState: { document: documentOf('ABCDE') } });
  try {
    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({ anchor: { path: [0, 0], offset: 1 }, head: { path: [0, 0], offset: 3 } }),
    });
    const capture = editor.queries.run(ReadDocClipboardSelectionQuery, undefined)!;
    expect(capture.data.formats[DocClipboardMime.Text]).toBe('BC');
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('ABCDE');
    expect(capture.fragment.blocks[0].content?.[0].attrs).toEqual({ textStyle: { color: 'red' } });
  } finally {
    editor.destroy();
  }
});

it('DOC-010 cuts only the captured selection and restores every attribute and identity on undo', () => {
  const document = documentOf('ABCDE');
  const editor = createHeadlessDocEditor({ documentState: { document } });
  try {
    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({ anchor: { path: [0, 0], offset: 1 }, head: { path: [0, 0], offset: 3 } }),
    });
    const capture = editor.queries.run(ReadDocClipboardSelectionQuery, undefined)!;
    editor.commands.run(CutDocSelectionCommand, capture);
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('ADE');
    editor.commands.run(UndoDocCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(document);
    editor.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({ anchor: { path: [0, 0], offset: 0 }, head: { path: [0, 0], offset: 1 } }),
    });
    expect(() => editor.commands.run(CutDocSelectionCommand, capture)).toThrow('selection changed');
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('ABCDE');
  } finally {
    editor.destroy();
  }
});

it('DOC-018 a collapsed selection supplies no cut plan and remains editable', () => {
  const editor = createHeadlessDocEditor({ documentState: { document: documentOf('ABCDE') } });
  try {
    expect(editor.queries.run(ReadDocClipboardSelectionQuery, undefined)).toBeNull();
    editor.commands.run(InsertDocTextCommand, { text: 'X' });
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('XABCDE');
  } finally {
    editor.destroy();
  }
});

it('DOC-012 multiline paste preserves blank and trailing paragraphs in one undoable transaction', () => {
  const document = documentOf('original');
  const editor = createHeadlessDocEditor({ documentState: { document } });
  try {
    editor.commands.run(SelectAllDocCommand, undefined);
    editor.commands.run(PasteDocClipboardCommand, {
      data: { formats: { [DocClipboardMime.Text]: 'ONE\r\n\r\nTHREE\r\n' } },
    });
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('ONE\n\nTHREE\n');
    editor.commands.run(UndoDocCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(document);
    editor.commands.run(RedoDocCommand, undefined);
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('ONE\n\nTHREE\n');
  } finally {
    editor.destroy();
  }
});

it('DOC-028 structured paste preserves rich runs, retains the suffix and allocates fresh identities', () => {
  const document = [
    DocNodeRegistry.create({
      id: 'block',
      type: 'paragraph',
      content: [
        { id: 'a', type: 'text', text: 'AB', attrs: { textStyle: { bold: true } } },
        { id: 'b', type: 'text', text: 'CD', attrs: { textStyle: { italic: true } } },
      ],
    }),
  ];
  const editor = createHeadlessDocEditor({ documentState: { document } });
  try {
    editor.commands.run(SelectAllDocCommand, undefined);
    const capture = editor.queries.run(ReadDocClipboardSelectionQuery, undefined)!;
    const position = { path: [0, 1], offset: 1 };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: position, head: position }) });
    editor.commands.run(PasteDocClipboardCommand, { data: capture.data });
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('ABCABCDD');
    const result = editor.queries.run(ReadDocDocumentQuery, undefined).document;
    const pasted = result[0].content.filter((node) => node.id !== 'a' && node.id !== 'b');
    expect(pasted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: 'AB', attrs: { textStyle: { bold: true } } }),
        expect.objectContaining({ text: 'CD', attrs: { textStyle: { italic: true } } }),
      ]),
    );
    const ids = result[0].content.map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    editor.commands.run(UndoDocCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(document);
  } finally {
    editor.destroy();
  }
});

it('invalid or unsupported clipboard formats cannot delete the current selection', () => {
  const editor = createHeadlessDocEditor({ documentState: { document: documentOf('safe') } });
  try {
    editor.commands.run(SelectAllDocCommand, undefined);
    for (const fragment of [
      '{',
      JSON.stringify({ kind: 'searsuite.doc-fragment', version: 1, blocks: [{ type: 'unknown', content: [] }] }),
      JSON.stringify({
        kind: 'searsuite.doc-fragment',
        version: 1,
        blocks: [{ type: 'paragraph', content: [{ type: 'softBreak', text: 'invalid' }] }],
      }),
    ]) {
      editor.commands.run(PasteDocClipboardCommand, { data: { formats: { [DocClipboardMime.Fragment]: fragment } } });
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('safe');
    }
  } finally {
    editor.destroy();
  }
});

it('keeps custom clipboard codecs local, command guarded and disposable', () => {
  const codecs = new DocClipboardCodecRegistry();
  const custom = {
    mimeType: 'application/x-test-doc',
    priority: 200,
    encode: () => null,
    decode: (_text: string, context: { defaultBlockType: string; defaultTextType: string }) => ({
      blocks: [{ type: context.defaultBlockType, content: [{ type: context.defaultTextType, text: 'custom' }] }],
    }),
  };
  codecs.register(custom);
  const editor = createDocKernelEditor({
    adapters: {
      platform: NodePlatform,
      registerEnvironment: (container) => container.registerInstance(DocClipboardCodecRegistry.symbol, codecs),
    },
    documentState: { document: documentOf('safe') },
  });
  const other = createHeadlessDocEditor({ documentState: { document: documentOf('safe') } });
  try {
    expect(() => codecs.register({ ...custom, mimeType: 'application/x-late' })).toThrow('editor.commands.run');
    editor.commands.run(SelectAllDocCommand, undefined);
    editor.commands.run(PasteDocClipboardCommand, { data: { formats: { [custom.mimeType]: 'payload' } } });
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('custom');
    other.commands.run(SelectAllDocCommand, undefined);
    other.commands.run(PasteDocClipboardCommand, { data: { formats: { [custom.mimeType]: 'payload' } } });
    expect(other.queries.run(ReadDocTextQuery, undefined)).toBe('safe');
  } finally {
    editor.destroy();
    other.destroy();
  }
});

it('BUG-1275 expands a paste at the trailing cell and undoes both axes with the data', () => {
  const table = DocNodeRegistry.create({
    type: DocTableNodeType.Table,
    attrs: { rows: 1, columns: 1 },
    content: [{ type: DocTableNodeType.Row, content: [{ type: DocTableNodeType.Cell, content: documentOf('old') }] }],
  });
  const editor = createHeadlessDocEditor({ documentState: { document: [table] } });
  const read = () => editor.queries.run(ReadDocDocumentQuery, undefined).document[0];
  try {
    const point = { type: DocSelectionPointType.Cell, tablePath: [0], row: 0, column: 0 } as const;
    const item = {
      type: DocSelectionType.Table, mode: DocTableSelectionMode.Cells, id: 'grid', groupId: 'grid',
      tablePath: [0], anchor: point, head: point,
    } as const;
    editor.commands.run(SetDocSelectionCommand, {
      selection: { selections: [item], primary: { selectionId: item.id, anchor: point, head: point } },
    });
    const before = read();
    editor.commands.run(PasteDocClipboardCommand, { data: { formats: { [DocClipboardMime.Text]: 'A\tB\nC\tD' } } });
    const result = read();
    expect(resolveDocTableGrid(result).columns).toBe(2);
    expect(result.content!.map(row => row.content!.map(cell => paraText(cell.content![0])))).toEqual([['A','B'],['C','D']]);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(before);
    editor.commands.run(RedoDocCommand, undefined);
    expect(read()).toEqual(result);
  } finally {
    editor.destroy();
  }
});
