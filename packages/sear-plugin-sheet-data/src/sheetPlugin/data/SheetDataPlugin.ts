import { createUpdateCellOTOperation } from '@searsuite/sear-domain-ot';
import { createTransaction } from '@searsuite/sear-domain-transaction';
import { Pipeline } from '@searsuite/sear-assembly-plugin';
import { PipelineExecutionCommand, TransactionPipelineCommand, type SheetCommandBus } from '@searsuite/sear-assembly-commands';
import { ApplySheetCellProjectionsCommand } from '../../ApplySheetCellProjectionsCommand';
import { SearError } from '@searsuite/sear-foundation-error';
import { type CellFormatTransferRegistry } from '@searsuite/sear-domain-cell-types';
import { type SheetFormatTransferRegistry } from '@searsuite/sear-assembly-plugin';
import { createSheetDataFormatTransfer } from '../../createSheetDataFormatTransfer';
import { SheetRangeMoveRegistry, SheetRangeReorderRegistry } from '@searsuite/sear-assembly-plugin';
import {
  createMatrixRangeMoveOperations,
  createMatrixRangeReorderOperations,
  hasMatrixRangeMoveConflict,
} from '@searsuite/sear-domain-matrix';
import {
  MatrixOT,
  MatrixOTActionName,
  MatrixTransactionOT,
  MatrixTransactionOTRelation,
  isUpdateCellOperation,
  type MatrixOTOperation,
  type Operation,
} from '@searsuite/sear-domain-ot';
import { deserializeSparseMatrix, serializeSparseMatrix } from '@searsuite/sear-domain-matrix';
import { Plugin, PluginKey, type PluginDocumentStateContribution } from '@searsuite/sear-assembly-plugin';
import { Injectable } from '@searsuite/sear-foundation-di';

import { Transaction } from '@searsuite/sear-domain-transaction';

import { createInvertibleProjectedOperations, createInvertibleSheetDataOperation } from '@searsuite/sear-domain-sheet';
import { SheetMatrix, type CellMatrixElement } from '@searsuite/sear-domain-sheet';
import { SheetDataFieldNamespace } from '@searsuite/sear-domain-sheet';
import { SheetDataMatrixFieldKey } from '@searsuite/sear-domain-sheet';

import { registerReadSheetCellDataQuery } from '@searsuite/sear-domain-sheet';
import { type SheetDataQueryRegistry } from '@searsuite/sear-domain-sheet';

/** State owned by SheetDataPlugin. */
export interface SheetDataPluginState {
  /** Main sheet matrix containing persisted cell values. */
  sheetData: SheetMatrix;
}

const pluginKey = new PluginKey('SheetDataPlugin');

/**
 * Plugin that owns the persisted sheet cell matrix.
 *
 * It applies cell and sheet-structure transactions through MatrixOT and builds
 * inverse OT payloads for inversion. Derived projections such as alignment and
 * dimensions live in their own feature plugins.
 */
@Injectable()
export class SheetDataPlugin extends Plugin<SheetDataPluginState> {
  readonly #formatCodecs: (() => CellFormatTransferRegistry) | undefined;

  /** Sheet data is state-only; duplicate render/event depth diagnostics do not apply. */
  public readonly warnOnDuplicateDepth = false;
  /** Sheet data transactions share the registered MatrixOT algebra. */
  public override readonly transactionOT = {
    ownerId: 'sheet.data',
    definition: MatrixTransactionOT,
    relations: [MatrixTransactionOTRelation],
    collaborative: true,
  };

  /** DI token for resolving the sheet data plugin. */
  public static readonly symbol: symbol = Symbol.for('SheetDataPlugin');
  /** Stable plugin key shared by all sheet data plugin instances. */
  public static readonly pluginKey = pluginKey;
  /** Document-state export contribution for persisted sheet cells. */
  public static readonly documentState: PluginDocumentStateContribution<SheetDataPluginState, SheetDataPluginState> = {
    key: 'sheet.data',
    capture: (state) => ({ sheetData: state.sheetData.clone() }),
    codec: {
      key: 'sheet.data',
      serialize: (state) => serializeSparseMatrix(state.sheetData),
      deserialize: (payload, path) => ({
        sheetData: deserializeSparseMatrix<CellMatrixElement, SheetMatrix>(payload, SheetMatrix, path),
      }),
    },
  };

  /** SheetDataPlugin owns the persisted sheet-data export module. */
  public override readonly documentState = SheetDataPlugin.documentState;

  /** Sheet data reacts to cell changes and row/column structure edits from any command owner. */
  public override interestedIn: string[] = [
    MatrixOTActionName.UpdateCell,
    MatrixOTActionName.RowInsert,
    MatrixOTActionName.RowDelete,
    MatrixOTActionName.RowMove,
    MatrixOTActionName.ColInsert,
    MatrixOTActionName.ColDelete,
    MatrixOTActionName.ColMove,
  ];

  /**
   * Constructs the sheet data plugin.
   * @param state - Shared sheet data state.
   */
  constructor(state: SheetDataPluginState, formatCodecs?: () => CellFormatTransferRegistry) {
    super({ key: pluginKey, state });
    this.#formatCodecs = formatCodecs;
  }

  /** Registers the sheet data matrix for commands, rendering, and collaboration. */
  public registerState() {
    return {
      key: this.key,
      state: this.getState(),
      dataEngine: {
        dataView: [
          {
            viewKey: SheetDataFieldNamespace,
            fieldKey: SheetDataMatrixFieldKey,
            select: function selectSheetDataMatrix(state: SheetDataPluginState) {
              return state.sheetData;
            },
          },
        ],
      },
    };
  }

  /** Contributes this owner's cell state to atomic range moves. */
  public registerFormatTransfers(registry: SheetFormatTransferRegistry): void {
    if (this.#formatCodecs)
      registry.register(createSheetDataFormatTransfer(this.key, () => this.getState().sheetData, this.#formatCodecs()));
  }

  public registerRangeMoves(registry: SheetRangeMoveRegistry): void {
    registry.register({
      id: 'sheet.data.rangeMove',
      hasConflict: ({ source, destination }) =>
        hasMatrixRangeMoveConflict(this.getState().sheetData, source, destination),
      plan: ({ source, destination }) => [
        {
          target: this.key,
          operations: createMatrixRangeMoveOperations(this.getState().sheetData, source, destination),
        },
      ],
    });
  }

  public registerRangeReorders(registry: SheetRangeReorderRegistry): void {
    registry.register({
      id: 'sheet.data.rangeReorder',
      plan: ({ range, destinationOf }) => [
        {
          target: this.key,
          operations: createMatrixRangeReorderOperations(this.getState().sheetData, range, destinationOf),
        },
      ],
    });
  }

  /** Publishes a live read-only projection for consumers that do not need an export snapshot. */
  /** Applies a committed source projection without invoking the cell draft editor. */
  public registerCommands(commands: SheetCommandBus): void {
    commands.register(ApplySheetCellProjectionsCommand, (updates) => {
      const matrix = this.getState().sheetData;
      const operations: Operation[] = [];
      const addresses = new Set<string>();
      for (const { row, column, value } of updates) {
        if (!Number.isSafeInteger(row) || !Number.isSafeInteger(column) ||
          row < 0 || column < 0 || row >= matrix.shape[0] || column >= matrix.shape[1]) {
          throw new SearError('Sheet cell projection address is outside the matrix.');
        }
        const address = `${row}:${column}`;
        if (addresses.has(address)) throw new SearError('Sheet cell projection contains duplicate addresses.');
        addresses.add(address);
        const previous = matrix.getItem(row, column);
        if (JSON.stringify(previous) !== JSON.stringify(value)) {
          operations.push(createUpdateCellOTOperation([row, column], value, previous));
        }
      }
      if (operations.length === 0) {
        return new PipelineExecutionCommand(ApplySheetCellProjectionsCommand.id, new Pipeline(ApplySheetCellProjectionsCommand.id));
      }
      return new TransactionPipelineCommand(
        ApplySheetCellProjectionsCommand.id,
        createTransaction(this.key, operations),
      );
    });
  }

  public registerQueries(queries: SheetDataQueryRegistry): void {
    registerReadSheetCellDataQuery(queries, () => this.getState().sheetData);
  }

  /**
   * Applies sheet-data operations to the persisted cell matrix.
   * @param pluginState - Current sheet data state.
   * @param transaction - Transaction containing MatrixOT-compatible operations.
   * @returns Updated plugin state, or null when the transaction has no relevant operations.
   */
  public apply(pluginState: SheetDataPluginState, transaction: Transaction): SheetDataPluginState | null {
    const operations = this.#createInvertibleSheetDataOperations(pluginState.sheetData, transaction);
    if (operations.length === 0) return null;
    MatrixOT.apply(pluginState.sheetData, operations);
    return pluginState;
  }

  #createInvertibleSheetDataOperations(
    matrix: SheetMatrix,
    transaction: Transaction,
  ): MatrixOTOperation<CellMatrixElement>[] {
    if (transaction.pluginKey !== SheetDataPlugin.pluginKey) return [];
    // Complete cell updates already carry their inverses. Only dependent projections need replay.
    const operations = transaction.operations as Operation[];
    if (operations.every((op) => isUpdateCellOperation(op) && op.uc.prev !== undefined)) {
      return operations.map((op) => createInvertibleSheetDataOperation(matrix, op)!);
    }
    return createInvertibleProjectedOperations(
      matrix,
      transaction.operations as Operation[],
      createInvertibleSheetDataOperation,
    );
  }
}
