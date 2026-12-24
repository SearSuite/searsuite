import { clearDocTableLocalFill, FormatDocTableCellsCommand, ReadDocTableCellAlignmentQuery, SheetVerticalAlignment, planDocTableCellFormat, readDocTableCellAlignment } from './DocTableCellFormats';
import { CellTypeCatalog, registerBuiltinCellDefinitions } from '@searsuite/sear-domain-cell';
import { DocTableClipboardCodec } from './DocTableClipboardCodec';
import { DocClipboardCodecRegistry } from '../../clipboard/DocClipboardCodecRegistry';
import { registerDocTableRangeCodec } from './DocTableRangeClipboard';
import { DocBlockInteractionRegistry } from '../../blockInteraction/DocBlockInteractionRegistry';
import { registerStandardDocBlockActions } from '../../blockInteraction/DocBlockEditingPlugin';
import { DocCommandBus, createAxisReorderPlan, defineDocCommand, type DocCommandResult, type DocQueryRegistry, type SheetMoveAxisInput } from '@searsuite/sear-assembly-commands';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import {
  DocNodeRegistry,
  DocSelectionRegistry,
  DocTableAttribute,
  DocTableCellFormatAttribute,
  DocTableSelectionMode,
  DocSelectionType,
  getPrimaryDocSelection,
  isDocTextSelection,
  isDocTableSelection,
  isDocBlockSelection,
  docPathsEqual,
  DocTableNodeType,
  resolveDocTableGrid,
  type TableAttrs,
  type TableAxisCSR,
  type ReadonlyDocNodeSchema,
  TableNode,
  TableRowNode,
  registerTableDocNodes,
  type DocCellSelectionPoint,
  type RichDocNode,
  type DocTableSelection,
  type DocBlockSelection,
} from '@searsuite/sear-domain-doc';
import { RichDocOTActionName } from '@searsuite/sear-domain-ot';
import { Injectable, Scope } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';

import {
  DocPlugin,
  type DocPluginServiceContext,
  type DocPluginSetupContext,
  type DocPluginSetupRuntime,
} from '../../plugin/DocPluginContracts';

import { docTableSelectionContainer, docTableSelectionDefinition } from './DocTableSelection';
import { planDocTableTab } from './DocTableTabNavigation';
import { deleteBackwardCommand, editDocSelection } from '@searsuite/sear-domain-commands';
import {
  MergeDocTableCellsCommand, UnmergeDocTableCellsCommand, ClearDocTableCellsCommand, DeleteDocTableCommand,
  ReadDocTableActionsQuery, DocTableActionRegistry, resolveDocTableActionTarget, mergeDocTableCells, unmergeDocTableCells,
} from './DocTableActions';
import {
  readDocTableGridSize,
  resizeDocTableGrid,
  ReadDocTableGridSizeQuery,
  PreviewDocTableGridQuery,
  previewDocTableGrid,
  ResizeDocTableGridCommand,
} from './DocTableGridResize';
import { moveDocTableGrid } from './DocTableGridEdit';
import { createEmptyDocTableCell } from './DocTableStructure';
import { docTableAxisActions } from './DocTableAxisActions';
import { createDocCommand } from '../../plugin/DocPluginCommandUtils';

/** Immutable table address shared by table mutation commands. */
export interface DocTableCommandSource {
  /** Exact immutable source node supplied by the committed document query. */
  readonly table: ReadonlyDocNodeSchema;
  /** Last observed top-level table index. */
  readonly tableIndex: number;
}

/** Moves a contiguous block of complete logical rows or columns in an existing table. */
export interface MoveDocTableAxisInput extends DocTableCommandSource, SheetMoveAxisInput {}

/** Reorders complete table rows in a single reversible Doc transaction. */
export const MoveDocTableRowsCommand = defineDocCommand<MoveDocTableAxisInput, DocCommandResult & { readonly applied: boolean }>(
  'doc.table.moveRows',
);
/** Reorders complete table columns in a single reversible Doc transaction. */
export const MoveDocTableColumnsCommand = defineDocCommand<MoveDocTableAxisInput, DocCommandResult & { readonly applied: boolean }>(
  'doc.table.moveColumns',
);

/** Sets one sparse dimension attribute on an existing table. */
export interface ResizeDocTableInput extends DocTableCommandSource {
  /** Dimension attribute owned by the selected logical axis. */
  readonly attribute: DocTableAttribute.RowHeights | DocTableAttribute.ColumnWidths;
  /** Persisted sparse dimension values for the selected axis. */
  readonly sizes: TableAxisCSR;
}

/** Persists a table resize using Doc's attribute transaction. */
export const ResizeDocTableCommand = defineDocCommand<ResizeDocTableInput, DocCommandResult & { readonly applied: boolean }>(
  'doc.resizeTable',
);

/** Input accepted by InsertDocTableCommand. */
export interface InsertDocTableInput {
  /** Number of rows in the inserted table. */
  readonly rows: number;
  /** Number of columns in the inserted table. */
  readonly columns: number;
  /** Select the first logical cell after insertion, for an interactive host. */
  readonly selectInsertedTable?: boolean;
}

/** Inserts a table block at the current document position. */
export const InsertDocTableCommand = defineDocCommand<InsertDocTableInput>('doc.insertTable');

/** Moves the active caret or selection one cell within the focused Doc table. */
export const NavigateDocTableTabCommand = defineDocCommand<
  { readonly backward: boolean }, DocCommandResult & { readonly cell?: DocCellSelectionPoint }
>('doc.table.tab');

/** Contributes table model and insertion command without adding table knowledge to Core. */
@Injectable()
export class TablePlugin extends DocPlugin<null> {
  public readonly repaint = true;
  public readonly reflow = true;
  /** DI token for resolving TablePlugin. */
  public static readonly symbol = Symbol.for('TablePlugin');

  #runtime: DocPluginSetupRuntime | null = null;
  #actions: DocTableActionRegistry | undefined;

  /** Creates a TablePlugin instance. */
  public constructor() {
    super({ key: new PluginKey('DocTable'), state: null });
  }

  /** Registers table node model support owned by this plugin. */
  public static registerServices(context: DocPluginServiceContext): void {
    registerTableDocNodes(context.container.resolve<DocNodeRegistry>(DocNodeRegistry.symbol));
    if (!context.container.hasBinding(CellTypeCatalog.symbol)) {
      CellTypeCatalog.install(context.container);
      registerBuiltinCellDefinitions(context.container.resolve<CellTypeCatalog>(CellTypeCatalog.symbol));
    }
    context.container.register(DocTableClipboardCodec.symbol, DocTableClipboardCodec, Scope.Singleton);
    context.container.register(DocTableActionRegistry.symbol, DocTableActionRegistry, Scope.Singleton);
    const selections = context.container.resolve<DocSelectionRegistry>(DocSelectionRegistry.symbol);
    selections.register(docTableSelectionDefinition);
    selections.registerContainer(docTableSelectionContainer);
  }

  public registerState() {
    return { key: this.key, state: null };
  }

  public apply(_state: null, _transaction: unknown): null {
    return null;
  }

  public configure(context: DocPluginSetupContext): void {
    this.#runtime = context.runtime;
    if (context.container.hasBinding(DocClipboardCodecRegistry.symbol))
      registerDocTableRangeCodec(context.container.resolve(DocClipboardCodecRegistry.symbol),
        context.container.resolve(DocTableClipboardCodec.symbol));
    if (context.container.hasBinding(DocBlockInteractionRegistry.symbol))
      registerStandardDocBlockActions(context.container.resolve(DocBlockInteractionRegistry.symbol), TableNode.nodeType);
    this.#actions = context.container.resolve<DocTableActionRegistry>(DocTableActionRegistry.symbol);
    for (const action of docTableAxisActions) this.#actions.register(action);
    this.#actions.register({ command: MergeDocTableCellsCommand, label: 'Merge cells', isEnabled: (target) => target.canMerge });
    this.#actions.register({ command: UnmergeDocTableCellsCommand, label: 'Unmerge cells', isEnabled: (target) => target.canUnmerge });
    this.#actions.register({ command: ClearDocTableCellsCommand, label: 'Clear contents', isEnabled: (target) => target.cells.length > 0 });
    this.#actions.register({ command: DeleteDocTableCommand, label: 'Delete table', wholeTable: true, destructive: true,
      isVisible: (target) => target.selection.tablePath.length === 1,
      isEnabled: (target) => target.selection.tablePath.length === 1 });
  }

  public start(): void {
    this.#actions?.seal();
  }

  public onEditorDestroy(): void {
    this.#runtime = null;
    this.#actions = undefined;
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(InsertDocTableCommand, this.#createInsertTableCommand.bind(this));
    commands.register(FormatDocTableCellsCommand, (input) => ({
      id: FormatDocTableCellsCommand.id,
      execute: () => {
        const target = this.#actionTarget();
        const pipeline = new Pipeline(FormatDocTableCellsCommand.id);
        const change = target && planDocTableCellFormat(target, input);
        if (!target) return { pipeline };
        const { input: editor } = this.#requireRuntime().document;
        const path = [...target.selection.tablePath];
        const transaction = editor.createTransaction((tr) => {
          if (change) tr.updateAttrs(path, input.attribute, change.data, change.previous);
          if (input.attribute === DocTableCellFormatAttribute.Fill) {
            for (const cell of target.cells) {
              const reset = clearDocTableLocalFill(target.table, path, cell);
              if (reset) tr.updateAttrs([...reset.path], reset.attribute, reset.value,
                target.table.content[cell.row].content[cell.childIndex].attrs[reset.attribute]);
            }
          }
          return tr;
        });
        if (transaction.operations.length) pipeline.addTransaction(FormatDocTableCellsCommand.id, transaction);
        return { pipeline };
      },
    }));
    commands.register(NavigateDocTableTabCommand, ({ backward }) => ({
      id: NavigateDocTableTabCommand.id,
      execute: () => {
        const { input, nodes } = this.#requireRuntime().document;
        const { pendingDoc, docSelection } = input.session;
        const target = planDocTableTab(pendingDoc, nodes, input.selectionRegistry, docSelection, backward);
        const pipeline = new Pipeline(NavigateDocTableTabCommand.id);
        if (!target) return { pipeline };
        if (target.selection === docSelection) return { pipeline, cell: target.cell };
        pipeline.addTransaction(NavigateDocTableTabCommand.id, input.createTransaction((tr) =>
          tr.setSelection(target.selection).setMeta('selectionOnly', true)));
        return { pipeline, cell: target.cell, effects: [{ type: 'reset-caret-blink' }] };
      },
    }));
    for (const [axis, command] of [[0, MoveDocTableRowsCommand], [1, MoveDocTableColumnsCommand]] as const) {
      commands.register(command, (input) => ({
        id: command.id,
        execute: () => this.#moveTableAxis(command.id, input, axis),
      }));
    }
    for (const action of docTableAxisActions) commands.register(action.command, () => createDocCommand(action.command.id, () => {
      const target = this.#actionTarget();
      const { input, nodes } = this.#requireRuntime().document;
      return input.createTransaction((tr, context) => {
        const selection = target && action.apply(tr, target, nodes);
        if (selection && context.selectionRegistry) tr.setSelection(context.selectionRegistry.withPrimary([selection]));
        return tr;
      });
    }));
    commands.register(MergeDocTableCellsCommand, () => this.#createCellActionCommand(MergeDocTableCellsCommand.id, mergeDocTableCells));
    commands.register(UnmergeDocTableCellsCommand, () => this.#createCellActionCommand(UnmergeDocTableCellsCommand.id, unmergeDocTableCells));
    commands.register(ClearDocTableCellsCommand, () => this.#createClearCellsCommand());
    commands.register(DeleteDocTableCommand, () => this.#createDeleteTableCommand());
    commands.register(ResizeDocTableGridCommand, (input) => ({
      id: ResizeDocTableGridCommand.id,
      execute: () => {
        const pipeline = new Pipeline(ResizeDocTableGridCommand.id);
        const runtime = this.#requireRuntime();
        const document = runtime.document.input.session.pendingDoc;
        const tableIndex =
          document[input.tableIndex] === input.table ? input.tableIndex : document.indexOf(input.table as RichDocNode);
        const table = document[tableIndex];
        if (table?.type !== DocTableNodeType.Table) return { pipeline, applied: false };
        let applied = false;
        const transaction = runtime.document.input.createTransaction((tr, context) => {
          const size = resizeDocTableGrid(tr, table, tableIndex, input, input.allowDiscardContent === true, runtime.document.nodes);
          applied = size !== undefined;
          if (!size || !context.selectionRegistry) return tr;
          // A removed text caret has no physical path to map. Retain the nearest logical cell of the resized table.
          const state = runtime.document.input.session.docSelection;
          const primary = state.selections.length === 1 && getPrimaryDocSelection(state);
          if (primary && isDocTextSelection(primary) && !primary.draft && primary.head.path[0] === tableIndex && primary.anchor.path[0] === tableIndex) {
            const grid = resolveDocTableGrid(table);
            const points = [primary.anchor, primary.head].map(({ path }) => grid.rows[path[1]]?.cells[path[2]]);
            if (points.some((cell) => cell && (cell.row >= size.rows || cell.start >= size.columns))) {
              const head = points[1];
              if (head) {
                const point = { row: Math.min(head.row, size.rows - 1), column: Math.min(head.start, size.columns - 1) };
                const selection: DocTableSelection = { id: primary.id, groupId: primary.groupId,
                  type: DocSelectionType.Table, tablePath: [tableIndex], mode: DocTableSelectionMode.Cells, anchor: point, head: point };
                tr.setSelection(context.selectionRegistry.withPrimary([selection]));
              }
            }
          }
          return tr;
        });
        if (!applied) return { pipeline, applied: false };
        pipeline.addTransaction(ResizeDocTableGridCommand.id, transaction);
        return { pipeline, applied: true };
      },
    }));
    commands.register(ResizeDocTableCommand, (input) => ({
      id: ResizeDocTableCommand.id,
      execute: () => this.#resizeTable(input),
    }));
  }

  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadDocTableCellAlignmentQuery, (defaultAlignment = SheetVerticalAlignment.Center) => {
      const target = this.#actionTarget();
      return target && readDocTableCellAlignment(target, defaultAlignment);
    });
    queries.register(PreviewDocTableGridQuery, (request) => {
      const runtime = this.#requireRuntime();
      const table = runtime.document.input.session.pendingDoc[request.tableIndex];
      return table === request.table && table.type === DocTableNodeType.Table ? previewDocTableGrid(table, request, runtime.document.nodes) : null;
    });
    queries.register(ReadDocTableGridSizeQuery, ({ tableIndex }) => {
      const runtime = this.#requireRuntime();
      const table = runtime.document.input.session.pendingDoc[tableIndex];
      return table?.type === DocTableNodeType.Table ? readDocTableGridSize(table, runtime.document.nodes) : null;
    });
    queries.register(ReadDocTableActionsQuery, () => {
      const target = this.#actionTarget();
      return target ? {
        selection: { ...target.selection,
          anchor: { row: target.range.shape[0][0], column: target.range.shape[0][1] },
          head: { row: target.range.shape[1][0], column: target.range.shape[1][1] } },
        actions: this.#actions?.read(target) ?? [],
      } : null;
    });
  }

  #actionTarget() {
    const { pendingDoc, docSelection } = this.#requireRuntime().document.input.session;
    return resolveDocTableActionTarget(pendingDoc, docSelection);
  }

  #createCellActionCommand(id: string, action: typeof mergeDocTableCells) {
    return createDocCommand(id, () => {
      const target = this.#actionTarget();
      if (!target) return this.#requireRuntime().document.input.createTransaction((tr) => tr);
      const { input, nodes } = this.#requireRuntime().document;
      const [start, end] = target.range.shape;
      const selection = { ...target.selection, anchor: { row: start[0], column: start[1] },
        head: { row: end[0], column: end[1] } };
      return input.createTransaction((tr, context) => {
        action(tr, target, nodes);
        if (tr.steps.length && context.selectionRegistry) tr.setSelection(context.selectionRegistry.withPrimary([selection]));
        return tr;
      });
    });
  }

  #createClearCellsCommand() {
    return createDocCommand(ClearDocTableCellsCommand.id, () => {
      const target = this.#actionTarget();
      const { input } = this.#requireRuntime().document;
      return input.createTransaction((tr, context) => {
        if (!target || !context.selectionRegistry) return tr;
        const selection = context.selectionRegistry.withPrimary([target.selection]);
        const clear = editDocSelection(deleteBackwardCommand(), deleteBackwardCommand());
        return clear(tr, { ...context, selectionState: selection }).setSelection(selection);
      });
    });
  }

  #createDeleteTableCommand() {
    return createDocCommand(DeleteDocTableCommand.id, () => {
      const target = this.#actionTarget();
      const { input } = this.#requireRuntime().document;
      return input.createTransaction((tr, context) => {
        if (!target || target.selection.tablePath.length !== 1 || !context.selectionRegistry) return tr;
        const [index] = target.selection.tablePath;
        const block: DocBlockSelection = {
          id: target.selection.id, groupId: target.selection.groupId, type: DocSelectionType.Block,
          parentPath: [], from: index, to: index + 1,
        };
        const selection = context.selectionRegistry.withPrimary([block]);
        const remove = deleteBackwardCommand();
        return editDocSelection(remove, remove)(tr, { ...context, selectionState: selection });
      });
    });
  }

  #moveTableAxis(id: string, input: MoveDocTableAxisInput, axis: 0 | 1): DocCommandResult & { readonly applied: boolean } {
    const pipeline = new Pipeline(id);
    const runtime = this.#requireRuntime();
    const { pendingDoc, docSelection } = runtime.document.input.session;
    const tableIndex = pendingDoc[input.tableIndex] === input.table ? input.tableIndex : pendingDoc.indexOf(input.table as RichDocNode);
    const table = pendingDoc[tableIndex];
    if (table?.type !== DocTableNodeType.Table) return { pipeline, applied: false };
    const grid = resolveDocTableGrid(table);
    const plan = createAxisReorderPlan(input, axis === 0 ? grid.rows.length : grid.columns);
    if (!plan.swaps.length) return { pipeline, applied: false };
    const transaction = runtime.document.input.createTransaction((tr, context) => {
      moveDocTableGrid(tr, table, [tableIndex], grid, axis, plan, runtime.document.nodes);
      const primary = getPrimaryDocSelection(docSelection);
      if (primary && isDocTableSelection(primary) && docPathsEqual(primary.tablePath, [tableIndex]) && context.selectionRegistry) {
        const start = plan.destination;
        const end = start + (input.count ?? 1) - 1;
        const selection: DocTableSelection = {
          ...primary, mode: axis === 0 ? DocTableSelectionMode.Rows : DocTableSelectionMode.Columns,
          anchor: { row: axis === 0 ? start : 0, column: axis === 1 ? start : 0 },
          head: { row: axis === 0 ? end : grid.rows.length - 1, column: axis === 1 ? end : grid.columns - 1 },
        };
        tr.setSelection(context.selectionRegistry.withPrimary([selection]));
      }
      return tr;
    });
    pipeline.addTransaction(id, transaction);
    return { pipeline, applied: true };
  }

  #resizeTable(input: ResizeDocTableInput): DocCommandResult & { readonly applied: boolean } {
    const pipeline = new Pipeline(ResizeDocTableCommand.id);
    const runtime = this.#requireRuntime();
    const document = runtime.document.input.session.pendingDoc;
    const tableIndex = document[input.tableIndex] === input.table
      ? input.tableIndex
      : document.indexOf(input.table as RichDocNode);
    const table = document[tableIndex];
    if (table?.type !== DocTableNodeType.Table) return { pipeline, applied: false };
    const { attribute, sizes } = input;
    if (attribute !== DocTableAttribute.RowHeights && attribute !== DocTableAttribute.ColumnWidths) {
      return { pipeline, applied: false };
    }
    const previous = (table.attrs as TableAttrs | undefined)?.[attribute];
    const count = previous?.shape[1] ?? (attribute === DocTableAttribute.RowHeights
      ? table.content.length : resolveDocTableGrid(table).columns);
    if (sizes.shape[0] !== 1 || sizes.shape[1] !== count ||
      !Number.isFinite(sizes.defaultValue) || sizes.defaultValue < 0 ||
      sizes.indices.length !== 2 || sizes.indices[0] !== 0 || sizes.indices[1] !== sizes.data.length ||
      sizes.indptr.length !== sizes.data.length ||
      sizes.data.some((size) => !Number.isFinite(size) || size < 0) ||
      sizes.indptr.some((index, position) => !Number.isSafeInteger(index) || index < 0 || index >= count ||
        (position > 0 && index <= sizes.indptr[position - 1]))) {
      return { pipeline, applied: false };
    }
    if (JSON.stringify(previous) === JSON.stringify(sizes)) return { pipeline, applied: true };
    const transaction = runtime.document.input.createTransaction((transaction) =>
      transaction.addStep({
        ops: [{
          p: [tableIndex, attribute],
          [RichDocOTActionName.UpdateAttrs]: { prev: previous, value: sizes },
        }],
        mapTextRange: (selection) => selection,
      }),
    );
    pipeline.addTransaction(ResizeDocTableCommand.id, transaction);
    return { pipeline, applied: true };
  }

  #createInsertTableCommand(input: InsertDocTableInput) {
    const plugin = this;
    function createInsertTableTransaction() {
      return plugin.#createInsertTableTransaction(input);
    }
    return createDocCommand(InsertDocTableCommand.id, createInsertTableTransaction);
  }

  #createInsertTableTransaction(input: InsertDocTableInput) {
    const rows = Math.max(1, Math.floor(input.rows));
    const columns = Math.max(1, Math.floor(input.columns));
    const runtime = this.#requireRuntime();
    const state = runtime.document.input.session;
    if (!Number.isSafeInteger(rows * columns) ||
      (input.selectInsertedTable && state.docSelection.selections.some((selection) => isDocTextSelection(selection) && selection.draft)))
      return runtime.document.input.createTransaction((tr) => tr);
    const insertIndex = Math.min(state.pendingDoc.length, this.#currentBlockIndex() + 1);
    const table = createTableNode(rows, columns, runtime.document.nodes);
    return runtime.document.input.createTransaction((transaction, currentState) => {
      transaction.insertNode([insertIndex], table);
      if (!input.selectInsertedTable || !currentState.selectionRegistry)
        return transaction.setTextSelection(currentState.textRange);
      const point = { row: 0, column: 0 };
      const selection: DocTableSelection = { id: 'inserted-table', groupId: 'inserted-table',
        type: DocSelectionType.Table, tablePath: [insertIndex], mode: DocTableSelectionMode.Cells, anchor: point, head: point };
      return transaction.setSelection(currentState.selectionRegistry.withPrimary([selection]));
    });
  }

  #currentBlockIndex(): number {
    const { input } = this.#requireRuntime().document;
    const primary = getPrimaryDocSelection(input.session.docSelection);
    if (primary && isDocTableSelection(primary)) return primary.tablePath[0];
    if (primary && isDocBlockSelection(primary)) return primary.parentPath[0] ?? primary.to - 1;
    const selection = input.readTextRange();
    return Math.max(0, selection.head.path[0] ?? 0);
  }

  #requireRuntime(): DocPluginSetupRuntime {
    if (!this.#runtime) throw new SearError('TablePlugin is not configured.');
    return this.#runtime;
  }
}

function createTableNode(rows: number, columns: number, nodes: DocNodeRegistry): RichDocNode {
  const content: RichDocNode[] = [];
  for (let rowIndex = 0; rowIndex < rows; rowIndex++) {
    const cells: RichDocNode[] = [];
    for (let columnIndex = 0; columnIndex < columns; columnIndex++) {
      cells.push(createEmptyDocTableCell(nodes));
    }
    content.push(
      nodes.create({
        type: TableRowNode.nodeType,
        content: cells,
      }),
    );
  }
  return nodes.create({
    type: TableNode.nodeType,
    attrs: { rows, columns },
    content,
  });
}
