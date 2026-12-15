import {
  createSheetTransaction,
  TransactionPipelineCommand,
  type SheetCommandBus,
  type SheetQueryRegistry,
} from '@searsuite/sear-assembly-commands';
import {
  createMatrixFormatTransfer,
  Plugin,
  PluginKey,
  type PluginDocumentStateContribution,
  type SheetFormatTransferRegistry,
  type SheetRangeMoveRegistry,
  type SheetRangeReorderRegistry,
} from '@searsuite/sear-assembly-plugin';
import {
  createMatrixRangeMoveOperations,
  createMatrixRangeReorderOperations,
  CSRMatrix,
  deserializeSparseMatrix,
  hasMatrixRangeMoveConflict,
  serializeSparseMatrix,
} from '@searsuite/sear-domain-matrix';
import { MatrixOT, MatrixOTActionName, MatrixTransactionOT, MatrixTransactionOTRelation, type Operation } from '@searsuite/sear-domain-ot';
import { createInvertibleProjectedOperations, SheetDataFieldNamespace } from '@searsuite/sear-domain-sheet';
import { type DataEngine } from '@searsuite/sear-domain-state';
import { type Transaction } from '@searsuite/sear-domain-transaction';
import { Injectable } from '@searsuite/sear-foundation-di';
import {
  planCellProtectionOperations,
  ReadRangeCellProtectionQuery,
  readProtectionSelection,
  SetRangeCellProtectionCommand,
  type SheetCellProtection,
} from './SheetCellProtectionCommands';
import { createCellFormatOperation } from './createCellFormatOperation';

interface ProtectionState {
  readonly cellProtections: CSRMatrix<SheetCellProtection | null>;
}

const pluginKey = new PluginKey('SheetCellProtectionPlugin');
export const SheetCellProtectionFieldKey = 'sheet.cellProtection';

export function readSheetCellProtections(data: DataEngine): CSRMatrix<SheetCellProtection | null> | null {
  return data.readDataViewField<CSRMatrix<SheetCellProtection | null>>(SheetDataFieldNamespace, SheetCellProtectionFieldKey) ?? null;
}

/** Owns the persisted protection format independently of values, formulas and typography. */
@Injectable()
export class SheetCellProtectionPlugin extends Plugin<ProtectionState> {
  public static readonly symbol = Symbol.for('SheetCellProtectionPlugin');
  public static readonly documentState: PluginDocumentStateContribution<ProtectionState, ProtectionState> = {
    key: 'sheet.cellProtections',
    capture: (state) => ({ cellProtections: state.cellProtections.clone() }),
    codec: {
      key: 'sheet.cellProtections',
      serialize: (state) => {
        if (!state.cellProtections) return undefined;
        const payload = serializeSparseMatrix(state.cellProtections);
        return payload.entries.length ? payload : undefined;
      },
      deserialize: (payload, path) => ({
        cellProtections: deserializeSparseMatrix<SheetCellProtection | null, CSRMatrix<SheetCellProtection | null>>(
          payload, CSRMatrix, path,
        ),
      }),
    },
  };

  public override readonly documentState = SheetCellProtectionPlugin.documentState;
  public override readonly transactionOT = {
    ownerId: SheetCellProtectionFieldKey,
    definition: MatrixTransactionOT,
    relations: [MatrixTransactionOTRelation],
    collaborative: true,
  };

  public override interestedIn: string[] = [
    MatrixOTActionName.UpdateCell,
    MatrixOTActionName.RowInsert, MatrixOTActionName.RowDelete, MatrixOTActionName.RowMove,
    MatrixOTActionName.ColInsert, MatrixOTActionName.ColDelete, MatrixOTActionName.ColMove,
  ];

  public constructor(state: ProtectionState) {
    super({ key: pluginKey, state });
  }

  public registerCommands(commands: SheetCommandBus): void {
    commands.register(SetRangeCellProtectionCommand, (input) => new TransactionPipelineCommand(
      SetRangeCellProtectionCommand.id,
      createSheetTransaction(this.key, planCellProtectionOperations(input, this.getState().cellProtections)),
    ));
  }

  public registerQueries(queries: SheetQueryRegistry): void {
    queries.register(ReadRangeCellProtectionQuery, (ranges) => readProtectionSelection(ranges, this.getState().cellProtections));
  }

  public registerState() {
    return {
      key: this.key,
      state: this.getState(),
      dataEngine: {
        dataView: [{
          viewKey: SheetDataFieldNamespace,
          fieldKey: SheetCellProtectionFieldKey,
          select: (state: ProtectionState) => state.cellProtections,
        }],
      },
    };
  }

  public registerFormatTransfers(registry: SheetFormatTransferRegistry): void {
    registry.register(createMatrixFormatTransfer(SheetCellProtectionFieldKey, this.key, () => this.getState().cellProtections));
  }

  public registerRangeMoves(registry: SheetRangeMoveRegistry): void {
    registry.register({
      id: 'sheet.cellProtection.rangeMove',
      hasConflict: ({ source, destination }) =>
        hasMatrixRangeMoveConflict(this.getState().cellProtections, source, destination),
      plan: ({ source, destination }) => [{
        target: this.key,
        operations: createMatrixRangeMoveOperations(this.getState().cellProtections, source, destination),
      }],
    });
  }

  public registerRangeReorders(registry: SheetRangeReorderRegistry): void {
    registry.register({
      id: 'sheet.cellProtection.rangeReorder',
      plan: ({ range, destinationOf }) => [{
        target: this.key,
        operations: createMatrixRangeReorderOperations(this.getState().cellProtections, range, destinationOf),
      }],
    });
  }

  public apply(state: ProtectionState, transaction: Transaction): ProtectionState | null {
    const operations = createInvertibleProjectedOperations(
      state.cellProtections,
      transaction.operations as Operation[],
      (matrix, operation) => createCellFormatOperation(matrix, operation, transaction.pluginKey === pluginKey),
    );
    if (operations.length === 0) return null;
    MatrixOT.apply(state.cellProtections, operations);
    return state;
  }
}
