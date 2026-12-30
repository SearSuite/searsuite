import { createDocTextSelectionState, getPrimaryDocTextRange } from '@searsuite/sear-domain-doc';
import {
  ClearDocCompositionCommand,
  ReadDocBlockInteractionQuery, DuplicateDocBlockCommand, MoveDocBlockCommand, MoveDocBlockDownCommand, MoveDocBlockUpCommand,
  DocBlockInteractionRegistry, ReadDocClipboardSelectionQuery, DeleteDocBackwardCommand,
  ResizeDocTableGridCommand, ReadDocTableGridSizeQuery, PreviewDocTableGridQuery,
  MoveDocTableRowsCommand, MoveDocTableColumnsCommand,
  ConvertDocTableToSheetCommand,
  convertDocTableToSheet,
  ReplaceDocTableCellContentsCommand,
  InsertDocTableCommand, DeleteDocTableCommand,
  MergeDocTableCellsCommand, UnmergeDocTableCellsCommand, ClearDocTableCellsCommand, ReadDocTableActionsQuery,
  InsertDocTableRowsAboveCommand, InsertDocTableRowsBelowCommand, DeleteDocTableRowsCommand,
  InsertDocTableColumnsLeftCommand, InsertDocTableColumnsRightCommand, DeleteDocTableColumnsCommand,
  DocCompositionObservation,
  DocHistoryStatusObservation,
  DocTableSheetAdapterPlugin,
  ReadDocCompositionQuery,
  ReadDocHistoryStatusQuery,
  SetDocCompositionCommand,
  type DocPluginRuntimeContext,
  type DocPluginSetupContext,
} from '@searsuite/sear-assembly-doc';
import { ReadDocCommittedStateQuery } from '@searsuite/sear-assembly-doc-kernel';
/** @jest-environment node */
import {
  defineDocCommand,
  defineDocQuery,
  type DocCommandBus,
  type DocQueryRegistry,
  InsertRowCommand, InsertColumnCommand, DeleteRowCommand, DeleteColumnCommand, MoveRowsCommand, MoveColumnsCommand,
} from '@searsuite/sear-assembly-commands';
import {
  DocPlugin,
  InsertDocTextCommand,
  RedoDocCommand,
  SetDocSelectionCommand,
  SplitDocParagraphCommand,
  UndoDocCommand,
} from '@searsuite/sear-assembly-doc';
import {
  CaptureDocSessionStateCommand,
  DocCommitObservation,
  DocDocumentObservation as DocumentObservation,
  ReadDocDocumentQuery,
  ReadDocSelectionQuery,
  ReadDocTextQuery,
  createDocKernelEditor,
} from '@searsuite/sear-assembly-doc-kernel';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import {
  DocNodeRegistry,
  DocTableAttribute,
  DocTableCellAttribute,
  DocTableNodeType,
  DocSelectionPointType, DocSelectionType, DocTableSelectionMode, resolveDocTableGrid, paraText,
  type DocBlockSelection,
  ParagraphNode,
  TextNode,
  type RichDocNode,
  type TableCellSchema,
  type TableSchema,
} from '@searsuite/sear-domain-doc';
import { createTransaction, TRANSACTION_ORIGIN_META_KEY, TransactionOrigin, type Transaction } from '@searsuite/sear-domain-transaction';
import { Injectable, type Container } from '@searsuite/sear-foundation-di';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import { createHeadlessDocEditor, createHeadlessEditor } from '../src';
import { createTestChannel } from './createTestChannel';
import { createEmptySheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import { ExportSheetStateCommand } from '@searsuite/sear-assembly-sheet-kernel';
import { UndoSheetCommand, RedoSheetCommand } from '@searsuite/sear-plugin-history';
import { type DimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';

function documentOf(text: string): RichDocNode[] {
  return [
    DocNodeRegistry.create({
      type: ParagraphNode.nodeType,
      attrs: {},
      content: [{ type: TextNode.nodeType, attrs: {}, content: [], text }],
    }),
  ];
}

test('optionally projects a whole Doc table to detached Sheet data through the Doc command bus', () => {
  const richText = [
    {
      type: ParagraphNode.nodeType,
      content: [{ type: TextNode.nodeType, text: '=SUM(A1:A3)', attrs: { textStyle: { color: '#123456' } } }],
    },
    { type: ParagraphNode.nodeType, content: [{ type: TextNode.nodeType, text: '第二段' }] },
  ];
  const anchor: TableCellSchema = {
    type: DocTableNodeType.Cell,
    attrs: { [DocTableCellAttribute.RowSpan]: 3, [DocTableCellAttribute.ColumnSpan]: 2 },
    content: richText,
  };
  const cell = { type: DocTableNodeType.Cell, content: documentOf('右侧') } as const;
  const table: TableSchema = {
    type: DocTableNodeType.Table,
    attrs: {
      rows: 1,
      columns: 2,
      [DocTableAttribute.RowHeights]: { shape: [1, 3], defaultValue: 32, data: [40], indices: [0, 1], indptr: [1] },
      [DocTableAttribute.ColumnWidths]: { shape: [1, 3], defaultValue: 120, data: [80], indices: [0, 1], indptr: [1] },
    },
    content: [
      { type: DocTableNodeType.HeaderRow, content: [anchor] },
      { type: DocTableNodeType.Row, content: [] },
      { type: DocTableNodeType.Row, content: [cell] },
    ],
  };
  const editor = createHeadlessDocEditor({
    plugins: [DocTableSheetAdapterPlugin],
    documentState: { document: documentOf('文档内容') },
  });
  const defaultEditor = createHeadlessDocEditor({ documentState: { document: [] } });
  try {
    expect(defaultEditor.commands.has(ConvertDocTableToSheetCommand)).toBe(false);
    expect(defaultEditor.commands.has(ReplaceDocTableCellContentsCommand)).toBe(false);
    expect(editor.commands.has(ReplaceDocTableCellContentsCommand)).toBe(true);
    const before = editor.queries.run(ReadDocDocumentQuery, undefined);
    const { sheetMatrix, cellMergeMatrix, rowSizes, columnSizes, success } = editor.commands.run(ConvertDocTableToSheetCommand, { table });
    expect(success).toBe(true);
    expect(sheetMatrix.shape).toEqual([3, 3]);
    expect(cellMergeMatrix.shape).toEqual([3, 3]);
    expect(rowSizes).toEqual(table.attrs?.[DocTableAttribute.RowHeights]);
    expect(columnSizes).toEqual(table.attrs?.[DocTableAttribute.ColumnWidths]);
    rowSizes!.data[0] = 48;
    columnSizes!.data[0] = 200;
    expect(table.attrs?.[DocTableAttribute.RowHeights]?.data).toEqual([40]);
    expect(table.attrs?.[DocTableAttribute.ColumnWidths]?.data).toEqual([80]);
    expect(sheetMatrix.getItem(0, 0)).toEqual({ type: 'richtext', value: richText });
    expect(sheetMatrix.getItem(1, 1)).toBeNull();
    expect(sheetMatrix.getItem(2, 0)).toBeNull();
    expect(sheetMatrix.getItem(2, 2)).toEqual({ type: 'richtext', value: cell.content });
    expect(cellMergeMatrix.getItem(0, 0)).toEqual({ endRow: 2, endColumn: 1 });
    expect(cellMergeMatrix.findRange(2, 1)?.getPoint(0)).toEqual([0, 0]);
    expect(cellMergeMatrix.findRange(2, 2)).toBeNull();
    const { cellAddresses } = convertDocTableToSheet(table);
    expect(cellAddresses.get(0)?.get(0)).toEqual({ row: 0, column: 0 });
    expect(cellAddresses.get(2)?.get(1)).toBeUndefined();
    expect(cellAddresses.get(2)?.get(2)).toEqual({ row: 2, column: 0 });

    const projectedAnchor = sheetMatrix.getItem(0, 0)?.value as typeof richText;
    projectedAnchor[0].content[0].text = '矩阵副本';
    expect(richText[0].content[0].text).toBe('=SUM(A1:A3)');
    expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
    expect(editor.queries.run(ReadDocHistoryStatusQuery, undefined)).toEqual({ canUndo: false, canRedo: false });
  } finally {
    editor.destroy();
    defaultEditor.destroy();
  }
});

test('replaces a source table cell through Doc history and rejects stale snapshots', () => {
  const table = DocNodeRegistry.create({
    type: DocTableNodeType.Table,
    content: [{
      type: DocTableNodeType.Row,
      content: [{
        type: DocTableNodeType.Cell,
        id: 'cell-1',
        attrs: { [DocTableCellAttribute.ColumnSpan]: 2 },
        content: documentOf('original'),
      }],
    }],
  });
  const editor = createHeadlessDocEditor({
    plugins: [DocTableSheetAdapterPlugin],
    documentState: { document: [...documentOf('before'), table] },
  });
  try {
    const before = editor.queries.run(ReadDocDocumentQuery, undefined);
    const source = editor.queries.run(ReadDocCommittedStateQuery, undefined).document[1];
    const input = { table: source, tableIndex: 1, cells: [{ row: 0, column: 0, content: documentOf('replacement') }] };
    expect(editor.commands.run(ReplaceDocTableCellContentsCommand, input).applied).toBe(true);
    const committed = editor.queries.run(ReadDocDocumentQuery, undefined);
    expect(committed.document[1].content[0].content[0]).toMatchObject({
      id: 'cell-1',
      attrs: { [DocTableCellAttribute.ColumnSpan]: 2 },
      content: [{ content: [{ text: 'replacement' }] }],
    });
    expect(editor.commands.run(ReplaceDocTableCellContentsCommand, {
      ...input, cells: [{ row: 0, column: 0, content: documentOf('stale') }],
    }).applied).toBe(false);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(committed);
    editor.commands.run(UndoDocCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(before);
    editor.commands.run(RedoDocCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined)).toEqual(committed);

    const current = editor.queries.run(ReadDocCommittedStateQuery, undefined).document[1];
    expect(editor.commands.run(ReplaceDocTableCellContentsCommand, {
      ...input, table: current, cells: [{ row: 0, column: 0, content: [] }],
    }).applied).toBe(true);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[1].content[0].content[0])
      .toMatchObject({ content: [{ content: [{ text: '' }] }] });
  } finally {
    editor.destroy();
  }
});

const Increment = defineDocCommand<void>('test.doc.increment');
const FailAfterStaging = defineDocCommand<void>('test.doc.failAfterStaging');
const ReadCounter = defineDocQuery<void, { count: number }>('test.doc.counter');
let retainedCounter: CounterPlugin | undefined;

@Injectable()
class CounterPlugin extends DocPlugin<{ count: number }> {
  public readonly repaint = false;
  public readonly reflow = false;
  public static readonly symbol = Symbol.for('test.DocCounter');
  public static readonly pluginKey = new PluginKey('test.DocCounter');
  public constructor() {
    super({ key: CounterPlugin.pluginKey, state: { count: 0 } });
    retainedCounter = this;
  }
  public configure(context: DocPluginSetupContext): void {
    expect('commands' in context.runtime).toBe(false);
    expect('layout' in context.runtime.document).toBe(false);
    expect('core' in context).toBe(false);
  }
  public initialize(context: DocPluginRuntimeContext): void {
    expect(context.runtime.commands.has(Increment)).toBe(true);
  }
  public registerState() {
    return { key: this.key, state: this.getState() };
  }
  public apply(state: { count: number }, transaction: Transaction) {
    return transaction.pluginKey === this.key ? { count: state.count + 1 } : null;
  }
  public registerCommands(commands: DocCommandBus): void {
    commands.register(Increment, () => ({
      id: Increment.id,
      execute: () => ({
        pipeline: new Pipeline(Increment.id).addTransaction('increment', createTransaction(this.key, [])),
      }),
    }));
    commands.register(FailAfterStaging, () => ({
      id: FailAfterStaging.id,
      execute: () => ({
        pipeline: new Pipeline(FailAfterStaging.id)
          .addTransaction('increment', createTransaction(this.key, []))
          .addLocalAction('fail', () => {
            throw new Error('staging rejected');
          }),
      }),
    }));
  }
  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadCounter, () => this.getState());
  }
}

describe('independent document business runtime', () => {
  it('edits and performs undo/redo in Node without constructing any presentation services', () => {
    let localContainer: Container | undefined;
    const editor = createDocKernelEditor({
      adapters: {
        platform: NodePlatform,
        registerEnvironment: (container) => {
          localContainer = container;
        },
      },
      documentState: { document: documentOf('Hello') },
    });
    try {
      for (const name of [
        'RenderContext',
        'SceneGraph',
        'BlockManager',
        'RenderEngine',
        'DocRenderEngine',
        'TextShaper',
        'DocLayoutEngine',
        'TextInput',
        'KeyboardRouter',
        'PointerCapture',
        'SearCoreDoc',
        'RenderCoordinatorManager',
      ]) {
        expect(localContainer!.hasBinding(Symbol.for(name))).toBe(false);
      }
      expect(Object.keys(editor).sort()).toEqual(['commands', 'destroy', 'observations', 'queries', 'services']);
      expect(editor.commands.has('doc.focus')).toBe(false);
      expect(editor.queries.has('doc.view.virtualLayout.read')).toBe(false);
      editor.commands.run(InsertDocTextCommand, { text: 'A' });
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('AHello');
      editor.commands.run(UndoDocCommand, void 0);
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Hello');
      editor.commands.run(RedoDocCommand, void 0);
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('AHello');
      expect(editor.queries.run(ReadDocTextQuery, void 0)).toBe('AHello');
    } finally {
      editor.destroy();
    }
  });

  it('owns third-party state, queries and atomic rollback independently of a view', () => {
    const editor = createHeadlessDocEditor({
      documentState: { document: documentOf('Hello') },
      plugins: [CounterPlugin],
    });
    try {
      expect(() => editor.commands.run(FailAfterStaging, void 0)).toThrow('staging rejected');
      expect(editor.queries.run(ReadCounter, void 0)).toEqual({ count: 0 });
      expect(editor.observations.getSnapshot(DocCommitObservation).revision).toBe(0);
      editor.commands.run(Increment, void 0);
      expect(editor.queries.run(ReadCounter, void 0)).toEqual({ count: 1 });
      expect(() => retainedCounter!.setState({ count: 99 })).toThrow();
      const detached = editor.queries.run(ReadCounter, void 0);
      try {
        detached.count = 99;
      } catch {
        /* Frozen snapshots are also detached. */
      }
      expect(editor.queries.run(ReadCounter, void 0).count).toBe(1);
    } finally {
      editor.destroy();
    }
  });

  it('publishes detached committed observations and isolates failing listeners', () => {
    const editor = createHeadlessDocEditor({ documentState: { document: documentOf('Hello') } });
    const revisions: number[] = [],
      texts: string[] = [];
    const dispose = editor.observations.subscribe(DocCommitObservation, (snapshot) => {
      revisions.push(snapshot.revision);
    });
    editor.observations.subscribe(DocumentObservation, (change) => {
      texts.push(change.text);
      throw new Error('consumer failed');
    });
    try {
      expect(() => editor.commands.run(InsertDocTextCommand, { text: 'A' })).not.toThrow();
      expect(revisions).toEqual([0, 1]);
      expect(texts).toEqual(['Hello', 'AHello']);
      const snapshot = editor.queries.run(ReadDocDocumentQuery, void 0);
      (snapshot.document[0]!.content[0] as TextNode).text = 'external mutation';
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('AHello');
    } finally {
      dispose();
      editor.destroy();
      editor.destroy();
    }
    expect(() => editor.commands.run(InsertDocTextCommand, { text: 'late' })).toThrow();
  });

  it('restores business selection and history sessions without any layout or input adapter', () => {
    const first = createHeadlessDocEditor({ documentState: { document: documentOf('Hello') } });
    first.commands.run(InsertDocTextCommand, { text: 'A' });
    first.commands.run(SetDocSelectionCommand, {
      selection: createDocTextSelectionState({ anchor: { path: [0, 0], offset: 2 }, head: { path: [0, 0], offset: 2 } }),
    });
    const document = first.queries.run(ReadDocDocumentQuery, undefined).document,
      sessionState = first.commands.run(CaptureDocSessionStateCommand, void 0).sessionState;
    first.destroy();
    const restored = createHeadlessDocEditor({ documentState: { document }, sessionState });
    try {
      expect(getPrimaryDocTextRange(restored.queries.run(ReadDocSelectionQuery, void 0))!.head.offset).toBe(2);
      restored.commands.run(UndoDocCommand, void 0);
      expect(restored.queries.run(ReadDocTextQuery, undefined)).toBe('Hello');
    } finally {
      restored.destroy();
    }
  });
});

describe('document business and presentation boundaries', () => {
  it('retains untouched nodes across a committed paragraph split', () => {
    const editor = createHeadlessDocEditor({
      documentState: { document: [...documentOf('Before'), ...documentOf('Hello world'), ...documentOf('After')] },
    });
    try {
      const cursor = { path: [1, 0], offset: 5 };
      editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: cursor, head: cursor }) });
      const before = editor.queries.run(ReadDocCommittedStateQuery, undefined).document;

      editor.commands.run(SplitDocParagraphCommand, undefined);

      const after = editor.queries.run(ReadDocCommittedStateQuery, undefined).document;
      expect(after).toHaveLength(4);
      expect(after[0]).toBe(before[0]);
      expect(after[3]).toBe(before[2]);
      expect(after[1].content[0]).toMatchObject({ text: 'Hello' });
      expect(after[2].content[0]).toMatchObject({ text: ' world' });
      expect(before[1].content[0]).toMatchObject({ text: 'Hello world' });
      expect(Object.isFrozen(after[2].content[0])).toBe(true);
      expect(getPrimaryDocTextRange(editor.queries.run(ReadDocSelectionQuery, undefined))!.head).toEqual({ path: [2, 0], offset: 0 });
    } finally {
      editor.destroy();
    }
  });

  it('owns logical IME state without a visual adapter or document-history mutation', () => {
    const editor = createHeadlessDocEditor({ documentState: { document: documentOf('Hello') } });
    const states: string[] = [];
    const dispose = editor.observations.subscribe(DocCompositionObservation, (state) => states.push(state.text));
    try {
      editor.commands.run(SetDocCompositionCommand, { text: '中文', caretOffset: 1 });
      expect(editor.queries.run(ReadDocCompositionQuery, undefined)).toEqual({ text: '中文', caretOffset: 1 });
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Hello');
      expect(editor.queries.run(ReadDocHistoryStatusQuery, undefined)).toEqual({ canUndo: false, canRedo: false });
      editor.commands.run(ClearDocCompositionCommand, undefined);
      expect(states).toEqual(['', '中文', '']);
    } finally {
      dispose();
      editor.destroy();
    }
  });

  it('offers frozen committed data for incremental consumers and detached export data for callers', () => {
    const editor = createHeadlessDocEditor({ documentState: { document: documentOf('Hello') } });
    try {
      const first = editor.queries.run(ReadDocCommittedStateQuery, undefined);
      expect(editor.queries.run(ReadDocCommittedStateQuery, undefined).document).toBe(first.document);
      expect(() => {
        (first.document[0].content[0] as TextNode).text = 'corrupt';
      }).toThrow();
      const detached = editor.queries.run(ReadDocDocumentQuery, undefined);
      (detached.document[0].content[0] as TextNode).text = 'local';
      editor.commands.run(InsertDocTextCommand, { text: 'A' });
      expect((first.document[0].content[0] as TextNode).text).toBe('Hello');
      expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('AHello');
    } finally {
      editor.destroy();
    }
  });
});

it('keeps custom Doc plugins independently selectable without installing the default feature bundle', () => {
  const editor = createHeadlessDocEditor({
    defaultPlugins: false,
    plugins: [CounterPlugin],
    documentState: { document: documentOf('Hello') },
  });
  try {
    expect(editor.commands.has(InsertDocTextCommand)).toBe(false);
    editor.commands.run(Increment, undefined);
    expect(editor.queries.run(ReadCounter, undefined)).toEqual({ count: 1 });
  } finally {
    editor.destroy();
  }
});

it('releases custom plugin resources when configuration fails before startup', () => {
  let disposed = 0;
  @Injectable()
  class FailingPlugin extends DocPlugin<null> {
    public readonly repaint = false;
    public readonly reflow = false;
    public static readonly symbol = Symbol('FailingDocPlugin');
    public constructor() {
      super({ key: new PluginKey('FailingDocPlugin'), state: null });
    }
    public registerState() {
      return { key: this.key, state: null };
    }
    public apply() {
      return null;
    }
    public configure(): void {
      throw new Error('configuration rejected');
    }
    public onEditorDestroy(): void {
      disposed += 1;
    }
  }
  expect(() =>
    createHeadlessDocEditor({ defaultPlugins: false, plugins: [FailingPlugin], documentState: { document: [] } }),
  ).toThrow('configuration rejected');
  expect(disposed).toBe(1);
});


test('merges and unmerges logical Doc table cells through shared headless commands', () => {
  const cell = (text: string, attrs = {}) => ({ type: DocTableNodeType.Cell, attrs, content: documentOf(text) });
  const table = DocNodeRegistry.create({
    type: DocTableNodeType.Table,
    content: [
      { type: DocTableNodeType.Row, content: [cell('A', { [DocTableCellAttribute.ColumnSpan]: 2 }), cell('B')] },
      { type: DocTableNodeType.Row, content: [cell('C'), cell('D'), cell('E')] },
    ],
  });
  const editor = createHeadlessDocEditor({ documentState: { document: [table] } });
  try {
    const read = () => editor.queries.run(ReadDocDocumentQuery, undefined).document[0];
    const original = JSON.parse(JSON.stringify(read()));
    const selection = {
      id: 'table-cut', groupId: 'table-cut', type: DocSelectionType.Table as const, tablePath: [0],
      mode: DocTableSelectionMode.Cells, anchor: { row: 0, column: 1 }, head: { row: 1, column: 1 },
    };
    const point = (position: { row: number; column: number }) => ({ ...position, type: DocSelectionPointType.Cell as const, tablePath: [0] });
    editor.commands.run(SetDocSelectionCommand, { selection: {
      selections: [selection], primary: { selectionId: selection.id, anchor: point(selection.anchor), head: point(selection.head) },
    } });
    expect(editor.queries.run(ReadDocTableActionsQuery, undefined)?.selection.anchor).toEqual({ row: 0, column: 0 });
    editor.commands.run(MergeDocTableCellsCommand, undefined);
    const merged = read();
    expect(merged.content![0].content![0].attrs).toMatchObject({
      [DocTableCellAttribute.RowSpan]: 2, [DocTableCellAttribute.ColumnSpan]: 2,
    });
    expect(merged.content![0].content![0].content!.map(paraText)).toEqual(['A', 'C', 'D']);
    expect(resolveDocTableGrid(merged).columns).toBe(3);
    editor.commands.run(UnmergeDocTableCellsCommand, undefined);
    expect(resolveDocTableGrid(read()).rows.map((row) => row.cells.length)).toEqual([3, 3]);
    editor.commands.run(ClearDocTableCellsCommand, undefined);
    expect(paraText(read().content![0].content![0].content![0])).toBe('');
    expect(paraText(read().content![1].content![2].content![0])).toBe('E');
    for (let index = 0; index < 3; index++) editor.commands.run(UndoDocCommand, undefined);
    expect(JSON.parse(JSON.stringify(read()))).toEqual(original);
  } finally {
    editor.destroy();
  }
});

test('inserts and removes the selected table block with reversible document history', () => {
  const editor = createHeadlessDocEditor({ documentState: { document: [...documentOf('before'), ...documentOf('after')] } });
  try {
    const read = () => editor.queries.run(ReadDocDocumentQuery, undefined).document;
    const original = read();
    editor.commands.run(DeleteDocTableCommand, undefined);
    expect(read()).toEqual(original);
    editor.commands.run(InsertDocTableCommand, { rows: Infinity, columns: 2, selectInsertedTable: true });
    expect(read()).toEqual(original);
    editor.commands.run(InsertDocTableCommand, { rows: 2, columns: 3, selectInsertedTable: true });
    const inserted = read();
    expect(inserted.map((node) => node.type)).toEqual(['paragraph', DocTableNodeType.Table, 'paragraph']);
    expect(resolveDocTableGrid(inserted[1])).toMatchObject({ columns: 3, rows: expect.any(Array) });
    expect(inserted[1].content).toHaveLength(2);
    expect(editor.queries.run(ReadDocSelectionQuery, undefined).selections[0]).toMatchObject({
      type: DocSelectionType.Table, tablePath: [1], anchor: { row: 0, column: 0 }, head: { row: 0, column: 0 },
    });
    expect(editor.queries.run(ReadDocTableActionsQuery, undefined)?.actions).toContainEqual({
      commandId: DeleteDocTableCommand.id, label: 'Delete table', enabled: true, destructive: true, wholeTable: true,
    });
    editor.commands.run(DeleteDocTableCommand, undefined);
    expect(read()).toEqual(original);
    expect(getPrimaryDocTextRange(editor.queries.run(ReadDocSelectionQuery, undefined))?.head.path).toEqual([1, 0]);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(inserted);
    expect(editor.queries.run(ReadDocSelectionQuery, undefined).selections[0]).toMatchObject({ tablePath: [1] });
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(original);
    editor.commands.run(RedoDocCommand, undefined);
    expect(read()).toEqual(inserted);
    editor.commands.run(RedoDocCommand, undefined);
    expect(read()).toEqual(original);
  } finally {
    editor.destroy();
  }
});

test('deleting the only table leaves a valid editable paragraph and undo restores its contents', () => {
  const table = DocNodeRegistry.create({
    type: DocTableNodeType.Table,
    content: [{ type: DocTableNodeType.Row, content: [{ type: DocTableNodeType.Cell, content: documentOf('saved') }] }],
  });
  const editor = createHeadlessDocEditor({ documentState: { document: [table] } });
  try {
    const caret = { path: [0, 0, 0, 0, 0], offset: 0 };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: caret, head: caret }) });
    editor.commands.run(DeleteDocTableCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document.map((node) => node.type)).toEqual(['paragraph']);
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('');
    editor.commands.run(UndoDocCommand, undefined);
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0]).toEqual(table);
  } finally {
    editor.destroy();
  }
});

test('unmerging a cell preceding a wide cell in a ragged row preserves the wide cell address', () => {
  const cell = (text: string, attrs = {}) => ({ type: DocTableNodeType.Cell, attrs, content: documentOf(text) });
  const table = DocNodeRegistry.create({
    type: DocTableNodeType.Table,
    content: [
      { type: DocTableNodeType.Row, content: [cell('A'), cell('B', { [DocTableCellAttribute.RowSpan]: 2 }), cell('C'), cell('D')] },
      { type: DocTableNodeType.Row, content: [cell('wide', { [DocTableCellAttribute.ColumnSpan]: 2 })] },
    ],
  });
  const editor = createHeadlessDocEditor({ documentState: { document: [table] } });
  try {
    const caret = { path: [0, 0, 1, 0, 0], offset: 0 };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: caret, head: caret }) });
    expect(editor.queries.run(ReadDocTableActionsQuery, undefined)?.actions.find((action) => action.commandId === UnmergeDocTableCellsCommand.id)?.enabled).toBe(true);
    editor.commands.run(UnmergeDocTableCellsCommand, undefined);
    const result = editor.queries.run(ReadDocDocumentQuery, undefined).document[0];
    expect(resolveDocTableGrid(result).rows[1].cells.map((cell) => [cell.start, cell.end])).toEqual([[0, 1], [1, 2], [2, 4]]);
    expect(paraText(result.content![1].content![2].content![0])).toBe('wide');
  } finally {
    editor.destroy();
  }
});


test('changes table grid shape atomically, rejects stale sources and undoes or redoes the entire resize', () => {
  const cell = (text: string) => ({ type: DocTableNodeType.Cell, content: documentOf(text) });
  const table = DocNodeRegistry.create({ type: DocTableNodeType.Table, attrs: { rows: 2, columns: 2 }, content: [
    { type: DocTableNodeType.Row, content: [cell('A'), cell('B')] },
    { type: DocTableNodeType.Row, content: [cell('C'), cell('D')] },
  ] });
  const editor = createHeadlessDocEditor({ documentState: { document: [table] } });
  try {
    const read = () => editor.queries.run(ReadDocCommittedStateQuery, undefined).document[0];
    const shape = () => editor.queries.run(ReadDocTableGridSizeQuery, { tableIndex: 0 });
    const original = JSON.parse(JSON.stringify(read()));
    const source = read();
    const resize = (rows: number, columns: number, allowDiscardContent = false, target = read()) =>
      editor.commands.run(ResizeDocTableGridCommand, { table: target, tableIndex: 0, rows, columns, allowDiscardContent });
    const selection = { path: [0, 0, 0, 0, 0], offset: 1 };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: selection, head: selection }) });
    const preview = editor.queries.run(PreviewDocTableGridQuery, { table: source, tableIndex: 0, rows: 4, columns: 3, allowDiscardContent: false });
    expect(preview?.content).toHaveLength(4);
    expect(resolveDocTableGrid(preview!).columns).toBe(3);
    expect(read()).toBe(source);
    expect(JSON.parse(JSON.stringify(read()))).toEqual(original);
    expect(editor.queries.run(ReadDocHistoryStatusQuery, undefined)).toMatchObject({ canUndo: false, canRedo: false });
    expect(resize(1, 1).applied).toBe(false);
    expect(resize(4, 3).applied).toBe(true);
    expect(shape()).toEqual({ rows: 4, columns: 3, minimumRows: 2, minimumColumns: 2 });
    expect(getPrimaryDocTextRange(editor.queries.run(ReadDocSelectionQuery, undefined))?.head).toEqual(selection);
    expect(resize(1, 1, true, source).applied).toBe(false);
    expect(resize(1, 1).applied).toBe(true);
    expect(shape()).toEqual({ rows: 2, columns: 2, minimumRows: 2, minimumColumns: 2 });
    expect(resize(1, 1, true).applied).toBe(true);
    expect(shape()).toEqual({ rows: 1, columns: 1, minimumRows: 1, minimumColumns: 1 });
    editor.commands.run(UndoDocCommand, undefined);
    expect(shape()).toMatchObject({ rows: 2, columns: 2 });
    editor.commands.run(UndoDocCommand, undefined);
    expect(shape()).toMatchObject({ rows: 4, columns: 3 });
    editor.commands.run(UndoDocCommand, undefined);
    expect(JSON.parse(JSON.stringify(read()))).toEqual(original);
    editor.commands.run(RedoDocCommand, undefined);
    expect(shape()).toMatchObject({ rows: 4, columns: 3 });
    const removedCaret = { path: [0, 1, 1, 0, 0], offset: 1 };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: removedCaret, head: removedCaret }) });
    expect(resize(1, 1, true).applied).toBe(true);
    expect(editor.queries.run(ReadDocSelectionQuery, undefined).selections).toMatchObject([{ type: DocSelectionType.Table,
      tablePath: [0], head: { row: 0, column: 0 } }]);
  } finally { editor.destroy(); }
});


function selectTableAxis(editor: ReturnType<typeof createHeadlessDocEditor>, mode: DocTableSelectionMode, start: number, end: number) {
  const point = (index: number) => ({ row: mode === DocTableSelectionMode.Rows ? index : 0, column: mode === DocTableSelectionMode.Columns ? index : 0 });
  const selection = { id: 'axis', groupId: 'axis', type: DocSelectionType.Table as const, tablePath: [0], mode, anchor: point(start), head: point(end) };
  editor.commands.run(SetDocSelectionCommand, { selection: { selections: [selection], primary: { selectionId: selection.id,
    anchor: { ...selection.anchor, type: DocSelectionPointType.Cell, tablePath: [0] },
    head: { ...selection.head, type: DocSelectionPointType.Cell, tablePath: [0] } } } });
}

test('edits selected rows and columns through contextual Headless commands and history', () => {
  const cell = (text: string) => ({ type: DocTableNodeType.Cell, content: documentOf(text) });
  const table = DocNodeRegistry.create({ type: DocTableNodeType.Table, attrs: { rows: 4, columns: 4 },
    content: Array.from({ length: 4 }, (_, row) => ({ type: DocTableNodeType.Row,
      content: Array.from({ length: 4 }, (_, col) => cell(`${row}:${col}`)) })) });
  const editor = createHeadlessDocEditor({ documentState: { document: [table] } });
  try {
    const read = () => editor.queries.run(ReadDocCommittedStateQuery, undefined).document[0];
    const original = read();
    const actions = () => editor.queries.run(ReadDocTableActionsQuery, undefined)?.actions ?? [];
    const texts = () => read().content!.map((row) => row.content!.map((cell) => paraText(cell.content![0])));
    selectTableAxis(editor, DocTableSelectionMode.Rows, 2, 1);
    expect(actions().slice(0, 3).map((action) => action.commandId)).toEqual([InsertDocTableRowsAboveCommand.id, InsertDocTableRowsBelowCommand.id, DeleteDocTableRowsCommand.id]);
    expect(actions().find((action) => action.commandId === DeleteDocTableRowsCommand.id)).toMatchObject({ enabled: true, destructive: true });
    editor.commands.run(InsertDocTableRowsAboveCommand, undefined);
    expect(texts().map((row) => row[0])).toEqual(['0:0', '', '', '1:0', '2:0', '3:0']);
    expect(editor.queries.run(ReadDocSelectionQuery, undefined).selections[0]).toMatchObject({ anchor: { row: 1 }, head: { row: 2 } });
    editor.commands.run(DeleteDocTableRowsCommand, undefined);
    expect(read()).toEqual(original);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read().content).toHaveLength(6);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(original);
    editor.commands.run(RedoDocCommand, undefined);
    expect(read().content).toHaveLength(6);
    editor.commands.run(RedoDocCommand, undefined);
    expect(read()).toEqual(original);
    selectTableAxis(editor, DocTableSelectionMode.Rows, 2, 2);
    editor.commands.run(InsertDocTableRowsBelowCommand, undefined);
    expect(texts().map((row) => row[0])).toEqual(['0:0', '1:0', '2:0', '', '3:0']);
    editor.commands.run(UndoDocCommand, undefined);
    selectTableAxis(editor, DocTableSelectionMode.Columns, 1, 2);
    expect(actions().slice(0, 3).map((action) => action.commandId)).toEqual([InsertDocTableColumnsLeftCommand.id, InsertDocTableColumnsRightCommand.id, DeleteDocTableColumnsCommand.id]);
    editor.commands.run(InsertDocTableColumnsRightCommand, undefined);
    expect(texts()[0]).toEqual(['0:0', '0:1', '0:2', '', '', '0:3']);
    editor.commands.run(DeleteDocTableColumnsCommand, undefined);
    expect(read()).toEqual(original);
    selectTableAxis(editor, DocTableSelectionMode.Columns, 0, 0);
    editor.commands.run(InsertDocTableColumnsLeftCommand, undefined);
    expect(texts()[0]).toEqual(['', '0:0', '0:1', '0:2', '0:3']);
    selectTableAxis(editor, DocTableSelectionMode.Columns, 0, 4);
    expect(actions().find((action) => action.commandId === DeleteDocTableColumnsCommand.id)?.enabled).toBe(false);
    const before = read();
    editor.commands.run(DeleteDocTableColumnsCommand, undefined);
    editor.commands.run(DeleteDocTableRowsCommand, undefined);
    expect(read()).toBe(before);
    selectTableAxis(editor, DocTableSelectionMode.Columns, 1, 2);
    editor.commands.run(DeleteDocTableColumnsCommand, undefined);
    expect(texts()[0]).toEqual(['', '0:2', '0:3']);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(before);
  } finally { editor.destroy(); }
});


test('Doc and Sheet apply equivalent sparse axis changes and merged geometry through their public commands', () => {
  const state = createEmptySheetDocumentState(4, 4);
  state.rowSizes.setDefaultValue(32);
  state.columnSizes.setDefaultValue(120);
  state.rowSizes.addItem(0, 1, 40);
  state.rowSizes.addItem(0, 3, 48);
  state.columnSizes.addItem(0, 1, 80);
  state.columnSizes.addItem(0, 3, 200);
  const axis = (matrix: DimensionsCSRMatrix) => ({ shape: [1, matrix.shape[1]],
    defaultValue: matrix.getDefaultValue(), ...matrix.toCSRData() });
  const cell = (text: string, attrs = {}) => ({ type: DocTableNodeType.Cell, attrs, content: documentOf(text) });
  const row = (...content: ReturnType<typeof cell>[]) => ({ type: DocTableNodeType.Row, content });
  const source = DocNodeRegistry.create({ type: DocTableNodeType.Table, attrs: { rows: 4, columns: 4,
    rowHeights: axis(state.rowSizes), columnWidths: axis(state.columnSizes) }, content: [
      row(cell('A'), cell('B'), cell('C'), cell('D')),
      row(cell('E'), cell('merged', { rowspan: 2, colspan: 2 }), cell('H')),
      row(cell('I'), cell('L')),
      row(cell('M'), cell('N'), cell('O'), cell('P')),
    ] });
  const initial = convertDocTableToSheet(source);
  state.sheetData = initial.sheetMatrix;
  state.cellMerges = initial.cellMergeMatrix;
  const doc = createHeadlessDocEditor({ documentState: { document: [source] } });
  const sheet = createHeadlessEditor({ sheetState: state });
  const originalDoc = doc.queries.run(ReadDocDocumentQuery, undefined).document[0];
  const compare = () => {
    const projected = convertDocTableToSheet(doc.queries.run(ReadDocDocumentQuery, undefined).document[0]);
    const committed = sheet.commands.run(ExportSheetStateCommand, undefined).sheetState;
    expect(projected.sheetMatrix.shape).toEqual(committed.sheetData.shape);
    expect(projected.rowSizes).toEqual(axis(committed.rowSizes));
    expect(projected.columnSizes).toEqual(axis(committed.columnSizes));
    expect(projected.cellMergeMatrix.getRanges().map((range) => range.shape))
      .toEqual(committed.cellMerges!.getRanges().map((range) => range.shape));
  };
  try {
    compare();
    selectTableAxis(doc, DocTableSelectionMode.Rows, 0, 0);
    doc.commands.run(InsertDocTableRowsAboveCommand, undefined);
    sheet.commands.run(InsertRowCommand, { index: 0 });
    compare();
    selectTableAxis(doc, DocTableSelectionMode.Columns, 0, 0);
    doc.commands.run(InsertDocTableColumnsLeftCommand, undefined);
    sheet.commands.run(InsertColumnCommand, { index: 0 });
    compare();
    selectTableAxis(doc, DocTableSelectionMode.Rows, 0, 1);
    doc.commands.run(DeleteDocTableRowsCommand, undefined);
    sheet.commands.run(DeleteRowCommand, { index: 0, count: 2 });
    compare();
    selectTableAxis(doc, DocTableSelectionMode.Columns, 0, 1);
    doc.commands.run(DeleteDocTableColumnsCommand, undefined);
    sheet.commands.run(DeleteColumnCommand, { index: 0, count: 2 });
    compare();
    for (let index = 0; index < 4; index++) {
      doc.commands.run(UndoDocCommand, undefined);
      sheet.commands.run(UndoSheetCommand, undefined);
      compare();
    }
    expect(doc.queries.run(ReadDocDocumentQuery, undefined).document[0]).toEqual(originalDoc);
    for (let index = 0; index < 4; index++) {
      doc.commands.run(RedoDocCommand, undefined);
      sheet.commands.run(RedoSheetCommand, undefined);
      compare();
    }
    for (let index = 0; index < 4; index++) {
      doc.commands.run(UndoDocCommand, undefined);
      sheet.commands.run(UndoSheetCommand, undefined);
    }
    for (const [mode, docCommand, sheetCommand, before] of [
      [DocTableSelectionMode.Rows, MoveDocTableRowsCommand, MoveRowsCommand, 4],
      [DocTableSelectionMode.Columns, MoveDocTableColumnsCommand, MoveColumnsCommand, 0],
    ] as const) {
      selectTableAxis(doc, mode, 1, 2);
      const table = doc.queries.run(ReadDocCommittedStateQuery, undefined).document[0];
      expect(doc.commands.run(docCommand, { table, tableIndex: 0, index: 1, count: 2, before: 2 }).applied).toBe(false);
      expect(doc.commands.run(docCommand, { table, tableIndex: 0, index: 1, count: 2, before }).applied).toBe(true);
      expect(doc.commands.run(docCommand, { table, tableIndex: 0, index: 1, count: 2, before }).applied).toBe(false);
      sheet.commands.run(sheetCommand, { index: 1, count: 2, before });
      compare();
      const projected = convertDocTableToSheet(doc.queries.run(ReadDocDocumentQuery, undefined).document[0]);
      const committed = sheet.commands.run(ExportSheetStateCommand, undefined).sheetState;
      for (let row = 0; row < projected.sheetMatrix.shape[0]; row++)
        for (let column = 0; column < projected.sheetMatrix.shape[1]; column++)
          expect(projected.sheetMatrix.getItem(row, column)).toEqual(committed.sheetData.getItem(row, column));
    }
    for (let index = 0; index < 2; index++) {
      doc.commands.run(UndoDocCommand, undefined);
      sheet.commands.run(UndoSheetCommand, undefined);
      compare();
    }
    expect(doc.queries.run(ReadDocDocumentQuery, undefined).document[0]).toEqual(originalDoc);

  } finally {
    doc.destroy();
    sheet.destroy();
  }
});

test('executes contributed block actions against the canonical selection and preserves node identity on moves', () => {
  const paragraph = documentOf('before')[0];
  const table = DocNodeRegistry.create({
    id: 'table-block',
    type: DocTableNodeType.Table,
    attrs: { rows: 1, columns: 1 },
    content: [{ type: DocTableNodeType.Row, content: [{ type: DocTableNodeType.Cell, content: documentOf('saved') }] }],
  });
  const after = documentOf('after')[0];
  const editor = createHeadlessDocEditor({ documentState: { document: [paragraph, table, after] } });
  try {
    const read = () => editor.queries.run(ReadDocDocumentQuery, undefined).document;
    const original = read();
    expect(editor.queries.run(ReadDocBlockInteractionQuery, 0)?.actions.find((action) => action.commandId === MoveDocBlockUpCommand.id)?.enabled).toBe(false);
    expect(editor.queries.run(ReadDocBlockInteractionQuery, -1)).toBeNull();
    expect(editor.queries.run(ReadDocBlockInteractionQuery, 1)?.moveCommandId).toBe(MoveDocBlockCommand.id);
    const selection: DocBlockSelection = { id: 'table', groupId: 'table', type: DocSelectionType.Block, parentPath: [], from: 1, to: 2 };
    editor.commands.run(SetDocSelectionCommand, { selection: { selections: [selection], primary: null } });
    expect(editor.queries.run(ReadDocBlockInteractionQuery, 1)?.selected).toBe(true);
    expect(editor.queries.run(ReadDocClipboardSelectionQuery, undefined)?.fragment.blocks[0]).toEqual(original[1]);
    editor.commands.run(MoveDocBlockCommand, { boundary: 3 });
    expect(read()).toEqual([original[0], original[2], original[1]]);
    expect(editor.queries.run(ReadDocBlockInteractionQuery, 2)?.selected).toBe(true);
    editor.commands.run(MoveDocBlockDownCommand, undefined);
    editor.commands.run(MoveDocBlockCommand, { boundary: NaN });
    expect(read()).toEqual([original[0], original[2], original[1]]);
    editor.commands.run(MoveDocBlockUpCommand, undefined);
    expect(read()).toEqual(original);
    editor.commands.run(DuplicateDocBlockCommand, undefined);
    const duplicated = read();
    expect(duplicated).toHaveLength(4);
    expect(duplicated[2]).toMatchObject({ type: 'table', attrs: original[1].attrs });
    expect(duplicated[2].id).toBeDefined();
    expect(duplicated[2].id).not.toBe(original[1].id);
    expect(editor.queries.run(ReadDocBlockInteractionQuery, 2)?.selected).toBe(true);
    editor.commands.run(DeleteDocBackwardCommand, undefined);
    expect(read()).toEqual(original);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(duplicated);
    editor.commands.run(UndoDocCommand, undefined);
    expect(read()).toEqual(original);
    editor.commands.run(RedoDocCommand, undefined);
    expect(read()).toEqual(duplicated);
  } finally {
    editor.destroy();
  }
});

test('runs a block-specific contributed command through its owning plugin without changes to the interaction plugin', () => {
  const MarkBlock = defineDocCommand<void>('doc.test.markBlock');
  let executed = false;
  @Injectable()
  class MarkContribution extends DocPlugin<null> {
    public static readonly symbol = Symbol.for('TestMarkBlockContribution');
    public readonly repaint = false;
    public readonly reflow = false;
    public constructor() { super({ key: new PluginKey('MarkBlockContribution'), state: null }); }
    public registerState() { return { key: this.key, state: null }; }
    public apply(): null { return null; }
    public configure({ container }: DocPluginSetupContext): void {
      container.resolve<DocBlockInteractionRegistry>(DocBlockInteractionRegistry.symbol).register({
        nodeType: ParagraphNode.nodeType,
        actions: [{ command: MarkBlock, label: 'Mark' }],
      });
    }
    public registerCommands(commands: DocCommandBus): void {
      commands.register(MarkBlock, () => ({ id: MarkBlock.id, execute: () => ({
        pipeline: new Pipeline(MarkBlock.id).addLocalAction(MarkBlock.id, () => { executed = true; }),
      }) }));
    }
  }
  const editor = createHeadlessDocEditor({ documentState: { document: documentOf(' custom ') }, plugins: [MarkContribution] });
  try {
    const action = editor.queries.run(ReadDocBlockInteractionQuery, 0)?.actions.find((entry) => entry.commandId === MarkBlock.id);
    expect(action).toEqual({ commandId: MarkBlock.id, label: 'Mark', enabled: true });
    const registered = editor.commands.getRegisteredCommands().find((entry) => entry.id === action?.commandId)!;
    expect(editor.commands.run(registered, undefined).success).toBe(true);
    expect(executed).toBe(true);
  } finally {
    editor.destroy();
  }
});

test('Doc sends the original edit before a synchronous undo from history observation', () => {
  const channel = createTestChannel('doc.input');
  const peerChannel = createTestChannel('doc.input');
  const editor = createHeadlessDocEditor({ documentState: { document: documentOf('hello') }, collaboration: channel });
  const peer = createHeadlessDocEditor({ documentState: { document: documentOf('hello') }, collaboration: peerChannel });
  try {
    const release = editor.observations.subscribe(DocHistoryStatusObservation, ({ canUndo }) => {
      if (!canUndo) return;
      release();
      editor.commands.run(UndoDocCommand, undefined);
    });
    editor.commands.run(InsertDocTextCommand, { text: 'X' });
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('hello');
    expect(channel.submitLocal.mock.calls).toEqual([
      ['doc.input', [{ p: [0, 0, 0], si: 'X' }]],
      ['doc.input', [{ p: [0, 0, 0], sd: 'X' }]],
    ]);
    for (const [owner, operations] of channel.submitLocal.mock.calls) peerChannel.receive(operations, owner);
    expect(peer.queries.run(ReadDocTextQuery, undefined)).toBe('hello');
    expect(peerChannel.submitLocal).not.toHaveBeenCalled();
  } finally {
    peer.destroy();
    editor.destroy();
  }
});

test('a retained Doc business plugin cannot resubmit an edit through a collaboration hook', () => {
  const channel = createTestChannel('doc.input');
  let bridge: ReturnType<DocPluginRuntimeContext['runtime']['plugins']['getAllPlugins']>[number] | undefined;
  let committed: Transaction | undefined;
  @Injectable()
  class Probe extends DocPlugin<null> {
    public static readonly symbol = Symbol('DocCollaborationProbe');
    public readonly repaint = false;
    public readonly reflow = false;
    public constructor() { super({ key: new PluginKey('DocCollaborationProbe'), state: null }); }
    public initialize({ runtime }: DocPluginRuntimeContext): void {
      bridge = runtime.plugins.getAllPlugins().find((plugin) => plugin.key.key.startsWith('DocCollaboration$'));
    }
    public registerState() { return { key: this.key, state: null }; }
    public apply(): null { return null; }
    public override onTransactionCommitted(edit: Transaction): void {
      committed = edit;
      if (!edit.operations.length) return;
      edit.operations[0]!.p[0] = 99;
      edit.operations.length = 0;
      edit.setMeta(TRANSACTION_ORIGIN_META_KEY, TransactionOrigin.Remote);
    }
  }
  const editor = createHeadlessDocEditor({
    documentState: { document: documentOf('hello') }, collaboration: channel, plugins: [Probe],
  });
  try {
    const authority: boolean[] = [];
    channel.submitLocal.mockImplementation(() => authority.push(editor.commands.isExecuting()));
    editor.commands.run(InsertDocTextCommand, { text: 'X' });
    expect(authority).toEqual([false]);
    expect(channel.submitLocal).toHaveBeenCalledWith('doc.input', [{ p: [0, 0, 0], si: 'X' }]);
    expect(bridge).toBeDefined();
    expect(committed).toBeDefined();
    bridge!.onTransactionCommitted?.(committed!);
    expect(channel.submitLocal).toHaveBeenCalledTimes(1);
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Xhello');
  } finally {
    editor.destroy();
  }
});

test('Doc collaboration is opt-in, rejects unknown owners and does not echo or undo remote input', () => {
  const standalone = createHeadlessDocEditor({ documentState: { document: documentOf('hello') } });
  expect(standalone.commands.has('doc.collaboration.receive')).toBe(false);
  standalone.destroy();
  const local = createTestChannel('doc.input');
  const peer = createTestChannel('doc.input');
  const editor = createHeadlessDocEditor({ documentState: { document: documentOf('hello') }, collaboration: local });
  const other = createHeadlessDocEditor({ documentState: { document: documentOf('hello') }, collaboration: peer });
  expect(local.registerContributor).toHaveBeenCalledWith(expect.objectContaining({ ownerId: 'doc.input' }));
  expect(() => local.receive([], 'unknown')).toThrow(/owner/);
  expect(() => local.receive([{ p: [] }])).toThrow();
  expect(() => editor.commands.run(defineDocCommand<number>('doc.collaboration.receive'), 1)).toThrow(/pending/);
  editor.commands.run(InsertDocTextCommand, { text: 'X' });
  expect(local.submitLocal).toHaveBeenCalledTimes(1);
  peer.receive(local.submitLocal.mock.calls[0][1]);
  expect(other.queries.run(ReadDocTextQuery, undefined)).toBe('Xhello');
  expect(peer.submitLocal).not.toHaveBeenCalled();
  expect(other.queries.run(ReadDocHistoryStatusQuery, undefined)).toEqual({ canUndo: false, canRedo: false });
  const cursor = { path: [0, 0], offset: 0 };
  other.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: cursor, head: cursor }) });
  other.commands.run(InsertDocTextCommand, { text: 'Y' });
  local.receive(peer.submitLocal.mock.calls[0][1]);
  expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('YXhello');
  editor.commands.run(UndoDocCommand, undefined);
  expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Yhello');
  editor.commands.run(RedoDocCommand, undefined);
  expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('YXhello');
  expect(local.submitLocal).toHaveBeenCalledTimes(3);
  editor.destroy();
  other.destroy();
  expect(() => local.receive([])).toThrow(/detached/);
});

test('Doc rebases stored selection offsets for undo, redo and remounted history after remote prefix edits', () => {
  const channel = createTestChannel('doc.input');
  const editor = createHeadlessDocEditor({ documentState: { document: documentOf('abc') }, collaboration: channel });
  const place = (offset: number) => {
    const point = { path: [0, 0], offset };
    editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState({ anchor: point, head: point }) });
  };
  const selection = () => getPrimaryDocTextRange(editor.queries.run(ReadDocSelectionQuery, undefined))!.head;
  place(3);
  editor.commands.run(InsertDocTextCommand, { text: 'd' });
  const prefix = { p: [0, 0, 0], si: 'X' };
  channel.receive([prefix]);
  place(1);
  editor.commands.run(UndoDocCommand, undefined);
  expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Xabc');
  expect(selection()).toEqual({ path: [0, 0], offset: 4 });
  editor.commands.run(RedoDocCommand, undefined);
  expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('Xabcd');
  expect(selection()).toEqual({ path: [0, 0], offset: 5 });
  editor.commands.run(UndoDocCommand, undefined);
  const nextPrefix = { ...prefix, si: 'Y' };
  channel.receive([nextPrefix]);
  const documentState = editor.queries.run(ReadDocDocumentQuery, undefined);
  const sessionState = editor.commands.run(CaptureDocSessionStateCommand, undefined).sessionState;
  editor.destroy();
  const restored = createHeadlessDocEditor({ documentState, sessionState });
  restored.commands.run(RedoDocCommand, undefined);
  expect(restored.queries.run(ReadDocTextQuery, undefined)).toBe('YXabcd');
  expect(getPrimaryDocTextRange(restored.queries.run(ReadDocSelectionQuery, undefined))!.head).toEqual({
    path: [0, 0], offset: 6,
  });
  restored.destroy();
});
