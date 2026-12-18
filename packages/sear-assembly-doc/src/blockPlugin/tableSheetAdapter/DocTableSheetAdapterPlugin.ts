import { defineDocCommand, type DocCommandBus, type DocCommandResult } from '@searsuite/sear-assembly-commands';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { findDocTextPath } from '@searsuite/sear-domain-commands';
import {
  DocTableNodeType,
  DocTableAttribute,
  type TableAttrs,
  docPathsEqual,
  normalizeDocForEdit,
  type DocCursorPos,
  type NodeSchema,
  type ReadonlyDocNodeSchema,
  type RichDocNode,
  type TableAxisCSR,
} from '@searsuite/sear-domain-doc';
import { RichDocOTActionName } from '@searsuite/sear-domain-ot';
import { type SheetMatrix } from '@searsuite/sear-domain-sheet';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { type CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import { DocPlugin, type DocPluginSetupContext, type DocPluginSetupRuntime } from '../../plugin/DocPluginContracts';
import { convertDocTableToSheet, visitDocTableCells } from './convertDocTableToSheet';

/** Input accepted by ConvertDocTableToSheetCommand. */
export interface ConvertDocTableToSheetInput {
  /** Complete table tree, including header rows and cells with spans. */
  readonly table: ReadonlyDocNodeSchema;
}

/** Detached Sheet data projected from one Doc table. */
export interface ConvertDocTableToSheetResult extends DocCommandResult {
  /** Rich-text cell values at their logical Sheet coordinates. */
  readonly sheetMatrix: SheetMatrix;
  /** Merge extents stored at each merged range's top-left anchor. */
  readonly cellMergeMatrix: CellMergeMatrix;
  /** Detached sparse row dimensions, when specified by the source table. */
  readonly rowSizes: TableAxisCSR | undefined;
  /** Detached sparse column dimensions, when specified by the source table. */
  readonly columnSizes: TableAxisCSR | undefined;
}

/** Projects a complete Doc table to Sheet data without changing editor state. */
export const ConvertDocTableToSheetCommand = defineDocCommand<
  ConvertDocTableToSheetInput,
  ConvertDocTableToSheetResult
>('doc.convertTableToSheet');

/** Immutable table address shared by table mutation commands. */
export interface DocTableCommandSource {
  /** Exact immutable source node supplied by the committed document query. */
  readonly table: ReadonlyDocNodeSchema;
  /** Last observed top-level table index. */
  readonly tableIndex: number;
}

/** Replaces one source cell's rich-document content against an immutable table snapshot. */
export interface ReplaceDocTableCellContentInput extends DocTableCommandSource {
  /** Source row child index. */
  readonly row: number;
  /** Source cell child index, excluding positions covered by merges. */
  readonly column: number;
  /** Replacement blocks containing the edited rich text. */
  readonly content: readonly ReadonlyDocNodeSchema[];
}

/** Result of a revision-checked table cell edit. */
export interface ReplaceDocTableCellContentResult extends DocCommandResult {
  /** False when the source table or requested cell no longer exists. */
  readonly applied: boolean;
}

/** Applies a table view's edit through the ordinary document transaction and history owner. */
export const ReplaceDocTableCellContentCommand = defineDocCommand<
  ReplaceDocTableCellContentInput,
  ReplaceDocTableCellContentResult
>('doc.replaceTableCellContent');

/** Sets one sparse dimension attribute on an existing table. */
export interface ResizeDocTableInput extends DocTableCommandSource {
  readonly attribute: DocTableAttribute.RowHeights | DocTableAttribute.ColumnWidths;
  readonly sizes: TableAxisCSR;
}

/** Persists the committed Sheet resize using Doc's attribute transaction. */
export const ResizeDocTableCommand = defineDocCommand<ResizeDocTableInput, DocCommandResult & { readonly applied: boolean }>(
  'doc.resizeTable',
);

/** Optional Doc business adapter for projecting tables and applying Sheet cell and dimension changes. */
@Injectable()
export class DocTableSheetAdapterPlugin extends DocPlugin<null> {
  public readonly repaint = true;
  public readonly reflow = true;
  /** DI token for resolving the adapter plugin. */
  public static readonly symbol = Symbol.for('DocTableSheetAdapterPlugin');

  #runtime: DocPluginSetupRuntime | null = null;

  /** Creates a stateless table data adapter. */
  public constructor() {
    super({ key: new PluginKey('DocTableSheetAdapter'), state: null });
  }

  public registerState() {
    return { key: this.key, state: null };
  }

  public apply(): null {
    return null;
  }

  public configure(context: DocPluginSetupContext): void {
    this.#runtime = context.runtime;
  }

  public onEditorDestroy(): void {
    this.#runtime = null;
  }

  public registerCommands(commands: DocCommandBus): void {
    const { id } = ConvertDocTableToSheetCommand;
    commands.register(ConvertDocTableToSheetCommand, ({ table }) => ({
      id,
      execute: () => {
        const { sheetMatrix, cellMergeMatrix, rowSizes, columnSizes } = convertDocTableToSheet(table);
        return { pipeline: new Pipeline(id), sheetMatrix, cellMergeMatrix, rowSizes, columnSizes };
      },
    }));
    commands.register(ResizeDocTableCommand, (input) => ({
      id: ResizeDocTableCommand.id,
      execute: () => this.#resizeTable(input),
    }));
    commands.register(ReplaceDocTableCellContentCommand, (input) => ({
      id: ReplaceDocTableCellContentCommand.id,
      execute: () => this.#replaceCellContent(input),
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
      ? table.content.length : visitDocTableCells(table)[1]);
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
        mapSelection: (selection) => selection,
      }),
    );
    pipeline.addTransaction(ResizeDocTableCommand.id, transaction);
    return { pipeline, applied: true };
  }

  #replaceCellContent(input: ReplaceDocTableCellContentInput): ReplaceDocTableCellContentResult {
    const pipeline = new Pipeline(ReplaceDocTableCellContentCommand.id);
    const runtime = this.#requireRuntime();
    const document = runtime.document.input.session.pendingDoc;
    // The immutable source reference is the revision guard. A preceding block may have moved.
    const tableIndex = document[input.tableIndex] === input.table
      ? input.tableIndex
      : document.indexOf(input.table as RichDocNode);
    const table = document[tableIndex];
    const row = table?.content[input.row];
    const cell = row?.content[input.column];
    if (
      table?.type !== DocTableNodeType.Table ||
      (row?.type !== DocTableNodeType.Row && row?.type !== DocTableNodeType.HeaderRow) ||
      cell?.type !== DocTableNodeType.Cell
    ) return { pipeline, applied: false };

    if (![tableIndex, input.row, input.column].every((index) => Number.isSafeInteger(index) && index >= 0)) {
      return { pipeline, applied: false };
    }
    const path = [tableIndex, input.row, input.column];
    const content = normalizeDocForEdit(input.content.map((block) => runtime.document.nodes.create(block as NodeSchema)));
    const replacement = { ...cell, content };
    const textPath = findDocTextPath(content, 'first', runtime.document.nodes);
    const mapCursor = (cursor: DocCursorPos): DocCursorPos => {
      if (!docPathsEqual(cursor.path.slice(0, path.length), path)) return cursor;
      // The host caret may still refer to the cell's old rich-text tree.
      return { path: textPath ? [...path, ...textPath] : path, offset: 0 };
    };
    const transaction = runtime.document.input.createTransaction((transaction) =>
      transaction.addStep({
        ops: [{
          p: path,
          [RichDocOTActionName.NodeDelete]: cell,
          [RichDocOTActionName.NodeInsert]: replacement,
        }],
        mapSelection: (selection) => ({
          anchor: mapCursor(selection.anchor),
          head: mapCursor(selection.head),
        }),
      }),
    );
    pipeline.addTransaction(ReplaceDocTableCellContentCommand.id, transaction);
    return { pipeline, applied: true };
  }

  #requireRuntime(): DocPluginSetupRuntime {
    if (!this.#runtime) throw new SearError('DocTableSheetAdapterPlugin is not configured.');
    return this.#runtime;
  }
}
