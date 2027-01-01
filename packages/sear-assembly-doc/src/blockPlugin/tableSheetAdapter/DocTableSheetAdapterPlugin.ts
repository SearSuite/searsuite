import { defineDocCommand, type DocCommandBus, type DocCommandResult } from '@searsuite/sear-assembly-commands';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { findDocTextPath } from '@searsuite/sear-domain-commands';
import {
  docTextPoint, DocSelectionUpdateMode, resolveDocSelectionGesture,
  DocTableNodeType,
  DocTableCellFormatAttribute,
  resolveDocTableGrid,
  type TableAttrs,
  normalizeDocForEdit,
  type DocCursorPos,
  type NodeSchema,
  type ReadonlyDocNodeSchema,
  type RichDocNode,
  type TableAxisCSR,
} from '@searsuite/sear-domain-doc';
import { docTableSelectionContainer } from '../table/DocTableSelection';
import { planDocTableFormatUpdates } from '../table/DocTableCellFormats';
import { type UpdateCellOTOperation, RichDocOTActionName, type RichDocOTOperation } from '@searsuite/sear-domain-ot';
import { type SheetMatrix } from '@searsuite/sear-domain-sheet';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { type CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import { DocPlugin, type DocPluginSetupContext, type DocPluginSetupRuntime } from '../../plugin/DocPluginContracts';
import { convertDocTableToSheet } from './convertDocTableToSheet';
import { type DocTableCommandSource } from '../table/TablePlugin';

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

/** Replaces source cells against one immutable table snapshot. */
export interface ReplaceDocTableCellContentsInput extends DocTableCommandSource {
  /** Committed Sheet format deltas in logical grid coordinates, including shared edges. */
  readonly formats?: Readonly<Partial<Record<DocTableCellFormatAttribute, readonly UpdateCellOTOperation<unknown>[]>>>;
  /** Physical source child indexes and their replacement rich-document blocks. */
  readonly cells: readonly {
    readonly row: number;
    readonly column: number;
    readonly content: readonly ReadonlyDocNodeSchema[];
  }[];
}

/** Result of a revision-checked table cell edit. */
export interface ReplaceDocTableCellContentsResult extends DocCommandResult {
  /** False when the source table or requested cell no longer exists. */
  readonly applied: boolean;
}

/** Applies a table view's edit through the ordinary document transaction and history owner. */
export const ReplaceDocTableCellContentsCommand = defineDocCommand<
  ReplaceDocTableCellContentsInput,
  ReplaceDocTableCellContentsResult
>('doc.replaceTableCellContents');

/** Optional Doc business adapter for projecting tables and applying Sheet cell and dimension changes. */
@Injectable()
export class DocTableSheetAdapterPlugin extends DocPlugin<null> {
  public readonly repaint = true;
  public readonly reflow = true;
  /** DI token for resolving the adapter plugin. */
  public static readonly symbol = Symbol.for('DocTableSheetAdapterPlugin');

  #releaseNavigation: (() => void) | undefined;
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
    const { input, nodes } = context.runtime.document;
    this.#releaseNavigation = input.registerEditRule((intent, state) => {
      if (intent.kind !== 'navigate' || !state.selectionState) return;
      const point = docTextPoint(intent.target.head), index = point.path[0];
      const table = state.pendingDoc[index];
      if (table?.type !== DocTableNodeType.Table) return;
      const cell = docTableSelectionContainer.resolvePoint(table, [index], point);
      if (!cell) return;
      const registry = input.selectionRegistry, source = { document: state.pendingDoc, nodes };
      const items = resolveDocSelectionGesture(cell, cell, registry, source);
      const selection = registry.selectGroup(state.selectionState, items, cell, cell, DocSelectionUpdateMode.Replace, source);
      return (tr) => tr.setSelection(selection);
    });
  }

  public onEditorDestroy(): void {
    this.#releaseNavigation?.();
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
    commands.register(ReplaceDocTableCellContentsCommand, (input) => ({
      id: ReplaceDocTableCellContentsCommand.id,
      execute: () => this.#replaceCellContents(input),
    }));
  }

  #replaceCellContents(input: ReplaceDocTableCellContentsInput): ReplaceDocTableCellContentsResult {
    const pipeline = new Pipeline(ReplaceDocTableCellContentsCommand.id);
    const runtime = this.#requireRuntime();
    const document = runtime.document.input.session.pendingDoc;
    // The immutable source reference is the revision guard. A preceding block may have moved.
    const tableIndex = document[input.tableIndex] === input.table
      ? input.tableIndex
      : document.indexOf(input.table as RichDocNode);
    const table = document[tableIndex];
    if (!Number.isSafeInteger(tableIndex) || tableIndex < 0 || table?.type !== DocTableNodeType.Table) {
      return { pipeline, applied: false };
    }
    const ops: RichDocOTOperation[] = [];
    const cursorPaths = new Map<string, DocCursorPos>();
    for (const update of input.cells) {
      if (![update.row, update.column].every((index) => Number.isSafeInteger(index) && index >= 0)) {
        return { pipeline, applied: false };
      }
      const row = table.content[update.row];
      const cell = row?.content[update.column];
      if ((row?.type !== DocTableNodeType.Row && row?.type !== DocTableNodeType.HeaderRow) || cell?.type !== DocTableNodeType.Cell) {
        return { pipeline, applied: false };
      }
      const path = [tableIndex, update.row, update.column];
      const key = path.join('.');
      if (cursorPaths.has(key)) return { pipeline, applied: false };
      const content = normalizeDocForEdit(update.content.map((block) => runtime.document.nodes.create(block as NodeSchema)));
      const textPath = findDocTextPath(content, 'first', runtime.document.nodes);
      cursorPaths.set(key, { path: textPath ? [...path, ...textPath] : path, offset: 0 });
      ops.push({ p: path, [RichDocOTActionName.NodeDelete]: cell, [RichDocOTActionName.NodeInsert]: { ...cell, content } });
    }
    if (input.formats) {
      const grid = resolveDocTableGrid(table);
      const shape: [number, number] = [grid.rows.length, grid.columns];
      for (const attribute of Object.values(DocTableCellFormatAttribute)) {
        const operations = input.formats[attribute];
        if (!operations?.length) continue;
        if (operations.some(({ p }) => p.length !== 2 || !p.every((index, axis) =>
          Number.isSafeInteger(index) && index >= 0 && index < shape[axis]!))) return { pipeline, applied: false };
        const change = planDocTableFormatUpdates((table.attrs as TableAttrs | undefined)?.[attribute], shape, operations);
        if (change) ops.push({ p: [tableIndex, attribute],
          [RichDocOTActionName.UpdateAttrs]: { prev: change.previous, value: change.data } });
      }
    }
    if (!ops.length) return { pipeline, applied: false };
    const mapCursor = (cursor: DocCursorPos): DocCursorPos => {
      // The host caret may still refer to the cell's old rich-text tree.
      return cursorPaths.get(cursor.path.slice(0, 3).join('.')) ?? cursor;
    };
    const transaction = runtime.document.input.createTransaction((transaction) =>
      transaction.addStep({
        ops,
        mapsTextPaths: true,
        mapTextRange: (selection) => ({
          anchor: mapCursor(selection.anchor),
          head: mapCursor(selection.head),
        }),
      }),
    );
    pipeline.addTransaction(ReplaceDocTableCellContentsCommand.id, transaction);
    return { pipeline, applied: true };
  }

  #requireRuntime(): DocPluginSetupRuntime {
    if (!this.#runtime) throw new SearError('DocTableSheetAdapterPlugin is not configured.');
    return this.#runtime;
  }
}
