import { DocCommandBus, defineDocCommand, type DocCommandResult } from '@searsuite/sear-assembly-commands';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import {
  DocNodeRegistry,
  DocSelectionRegistry,
  DocTableAttribute,
  DocTableNodeType,
  resolveDocTableGrid,
  type TableAttrs,
  type TableAxisCSR,
  type ReadonlyDocNodeSchema,
  TableCellNode,
  TableNode,
  TableRowNode,
  normalizeDocForEdit,
  registerTableDocNodes,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { RichDocOTActionName } from '@searsuite/sear-domain-ot';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';

import {
  DocPlugin,
  type DocPluginServiceContext,
  type DocPluginSetupContext,
  type DocPluginSetupRuntime,
} from '../../plugin/DocPluginContracts';

import { docTableSelectionContainer, docTableSelectionDefinition } from './DocTableSelection';
import { createDocCommand } from '../../plugin/DocPluginCommandUtils';

/** Immutable table address shared by table mutation commands. */
export interface DocTableCommandSource {
  /** Exact immutable source node supplied by the committed document query. */
  readonly table: ReadonlyDocNodeSchema;
  /** Last observed top-level table index. */
  readonly tableIndex: number;
}

/** Sets one sparse dimension attribute on an existing table. */
export interface ResizeDocTableInput extends DocTableCommandSource {
  readonly attribute: DocTableAttribute.RowHeights | DocTableAttribute.ColumnWidths;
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
}

/** Inserts a table block at the current document position. */
export const InsertDocTableCommand = defineDocCommand<InsertDocTableInput>('doc.insertTable');

/** Contributes table model and insertion command without adding table knowledge to Core. */
@Injectable()
export class TablePlugin extends DocPlugin<null> {
  public readonly repaint = true;
  public readonly reflow = true;
  /** DI token for resolving TablePlugin. */
  public static readonly symbol = Symbol.for('TablePlugin');

  #runtime: DocPluginSetupRuntime | null = null;

  /** Creates a TablePlugin instance. */
  public constructor() {
    super({ key: new PluginKey('DocTable'), state: null });
  }

  /** Registers table node model support owned by this plugin. */
  public static registerServices(context: DocPluginServiceContext): void {
    registerTableDocNodes(context.container.resolve<DocNodeRegistry>(DocNodeRegistry.symbol));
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
  }

  public onEditorDestroy(): void {
    this.#runtime = null;
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(InsertDocTableCommand, this.#createInsertTableCommand.bind(this));
    commands.register(ResizeDocTableCommand, (input) => ({
      id: ResizeDocTableCommand.id,
      execute: () => this.#resizeTable(input),
    }));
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
    const insertIndex = Math.min(state.pendingDoc.length, this.#currentBlockIndex() + 1);
    const table = createTableNode(rows, columns, runtime.document.nodes);
    return runtime.document.input.createTransaction((transaction, currentState) =>
      transaction.insertNode([insertIndex], table).setTextSelection(currentState.textRange),
    );
  }

  #currentBlockIndex(): number {
    const selection = this.#requireRuntime().document.input.readTextRange();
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
      cells.push(createTableCellNode(nodes));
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

function createTableCellNode(nodes: DocNodeRegistry): RichDocNode {
  return nodes.create({
    type: TableCellNode.nodeType,
    content: normalizeDocForEdit([]),
  });
}
