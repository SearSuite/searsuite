import { defineDocCommand, type DocCommandBus, type DocCommandResult } from '@searsuite/sear-assembly-commands';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { findDocTextPath } from '@searsuite/sear-domain-commands';
import {
  DocTableNodeType,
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
import { convertDocTableToSheet } from './convertDocTableToSheet';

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

/** Replaces one source cell's rich-document content against an immutable table snapshot. */
export interface ReplaceDocTableCellContentInput {
  /** Exact immutable source node supplied by the committed document query. */
  readonly table: ReadonlyDocNodeSchema;
  /** Last observed top-level table index. */
  readonly tableIndex: number;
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

/** Optional Doc business adapter for projecting tables and applying Sheet cell edits. */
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
    commands.register(ReplaceDocTableCellContentCommand, (input) => ({
      id: ReplaceDocTableCellContentCommand.id,
      execute: () => this.#replaceCellContent(input),
    }));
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
