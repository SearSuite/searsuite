import { ReadSheetCellTextStyleQuery } from './ReadSheetCellTextStyleQuery';
import { createSheetTransaction, type SheetCommandBus, type SheetQueryRegistry, TransactionPipelineCommand } from '@searsuite/sear-assembly-commands';
import { planTextIndentOperations, planTextWrapOperations, SetRangeTextIndentCommand, SetRangeTextWrapCommand } from './SetRangeTextWrapCommand';
import { SheetCellTextStyleFieldKey } from './SheetCellTextStyleDataField';
import { createCellFormatOperation } from './createCellFormatOperation';
import { type SheetCellStyleRegistry } from '@searsuite/sear-domain-cell-types';
import { createMatrixFormatTransfer, type SheetFormatMatrix, type SheetFormatTransferRegistry } from '@searsuite/sear-assembly-plugin';
import { SheetRangeMoveRegistry, SheetRangeReorderRegistry } from '@searsuite/sear-assembly-plugin';
import { createMatrixRangeMoveOperations, hasMatrixRangeMoveConflict } from '@searsuite/sear-domain-matrix';
import { Plugin, PluginKey, type PluginDocumentStateContribution } from '@searsuite/sear-assembly-plugin';
import { type SheetCellTextStyle } from '@searsuite/sear-domain-cell-types';
import {
  createMatrixRangeReorderOperations,
  CSRMatrix,
  deserializeSparseMatrix,
  serializeSparseMatrix,
} from '@searsuite/sear-domain-matrix';
import {
  MatrixOT,
  MatrixOTActionName,
  MatrixTransactionOT,
  MatrixTransactionOTRelation,
  type Operation,
} from '@searsuite/sear-domain-ot';
import { type Transaction } from '@searsuite/sear-domain-transaction';
import { Injectable } from '@searsuite/sear-foundation-di';
import { createInvertibleProjectedOperations, SheetDataFieldNamespace } from '@searsuite/sear-domain-sheet';

interface TextStyleState {
  cellTextStyles: CSRMatrix<SheetCellTextStyle | null>;
}

const pluginKey = new PluginKey('SheetCellTextStylePlugin');

/** Plugin owning cell typography, wrapping and their structural projections. */
@Injectable()
export class SheetCellTextStylePlugin extends Plugin<TextStyleState> {
  public registerCellStyles(registry: SheetCellStyleRegistry): void {
    registry.register({
      id: 'sheet.cell-text-style',
      properties: ['textStyle'],
      read: (row, column) => {
        const textStyle = this.getState().cellTextStyles.getItem(row, column);
        return textStyle == null ? {} : { textStyle };
      },
    });
  }

  public static readonly transactionOT = {
    ownerId: SheetCellTextStyleFieldKey,
    definition: MatrixTransactionOT,
    relations: [MatrixTransactionOTRelation],
    collaborative: true,
  };

  public override readonly transactionOT = SheetCellTextStylePlugin.transactionOT;

  public static readonly symbol: symbol = Symbol.for('SheetCellTextStylePlugin');
  public static readonly pluginKey = pluginKey;
  public static readonly documentState: PluginDocumentStateContribution<TextStyleState, TextStyleState> = {
    key: 'sheet.cellTextStyles',
    capture: (state) => ({ cellTextStyles: state.cellTextStyles.clone() }),
    codec: {
      key: 'sheet.cellTextStyles',
      serialize: (state) => state.cellTextStyles && serializeSparseMatrix(state.cellTextStyles),
      deserialize: (payload, path) => ({
        cellTextStyles: deserializeSparseMatrix<SheetCellTextStyle | null, CSRMatrix<SheetCellTextStyle | null>>(
          payload,
          CSRMatrix,
          path,
        ),
      }),
    },
  };

  public override readonly documentState = SheetCellTextStylePlugin.documentState;
  public override interestedIn: string[] = [
    MatrixOTActionName.UpdateCell,
    MatrixOTActionName.RowInsert,
    MatrixOTActionName.RowDelete,
    MatrixOTActionName.RowMove,
    MatrixOTActionName.ColInsert,
    MatrixOTActionName.ColDelete,
    MatrixOTActionName.ColMove,
  ];

  readonly #captureInline: SheetFormatMatrix<SheetCellTextStyle>['forEachStoredInRange'] | undefined;

  public constructor(state: TextStyleState, captureInline?: SheetFormatMatrix<SheetCellTextStyle>['forEachStoredInRange']) {
    super({ key: pluginKey, state });
    this.#captureInline = captureInline;
  }

  public registerCommands(commands: SheetCommandBus): void {
    commands.register(SetRangeTextWrapCommand, (input) => new TransactionPipelineCommand(
      SetRangeTextWrapCommand.id,
      createSheetTransaction(this.key, planTextWrapOperations(input, this.getState().cellTextStyles)),
    ));
    commands.register(SetRangeTextIndentCommand, (input) => new TransactionPipelineCommand(
      SetRangeTextIndentCommand.id,
      createSheetTransaction(this.key, planTextIndentOperations(input, this.getState().cellTextStyles)),
    ));
  }

  public registerQueries(queries: SheetQueryRegistry): void {
    const plugin = this;
    queries.register(ReadSheetCellTextStyleQuery, () => ({
      get shape(): [number, number] {
        const shape = plugin.getState().cellTextStyles.shape;
        return [shape[0], shape[1]];
      },
      getItem: (row: number, column: number) => {
        const style = this.getState().cellTextStyles.getItem(row, column);
        return style == null ? null : { ...style };
      },
    }));
  }

  public registerState() {
    return {
      key: this.key,
      state: this.getState(),
      dataEngine: {
        dataView: [{
          viewKey: SheetDataFieldNamespace,
          fieldKey: SheetCellTextStyleFieldKey,
          select: (state: TextStyleState) => state.cellTextStyles,
        }],
      },
    };
  }

  public registerFormatTransfers(registry: SheetFormatTransferRegistry): void {
    registry.register(
      createMatrixFormatTransfer<SheetCellTextStyle | null>(
        SheetCellTextStyleFieldKey, this.key, () => this.getState().cellTextStyles,
        (top, left, bottom, right, visit) => {
          const styles = this.getState().cellTextStyles;
          styles.forEachStoredInRange(top, left, bottom, right, visit);
          this.#captureInline?.(top, left, bottom, right, (inline, row, column) => {
            visit({ ...styles.getItem(row, column), ...inline }, row, column);
          });
        },
      ),
    );
  }

  public registerRangeMoves(registry: SheetRangeMoveRegistry): void {
    registry.register({
      id: 'sheet.cellTextStyle.rangeMove',
      hasConflict: ({ source, destination }) =>
        hasMatrixRangeMoveConflict(this.getState().cellTextStyles, source, destination),
      plan: ({ source, destination }) => [
        {
          target: this.key,
          operations: createMatrixRangeMoveOperations(this.getState().cellTextStyles, source, destination),
        },
      ],
    });
  }

  public registerRangeReorders(registry: SheetRangeReorderRegistry): void {
    registry.register({
      id: 'sheet.cellTextStyle.rangeReorder',
      plan: ({ range, destinationOf }) => [
        {
          target: this.key,
          operations: createMatrixRangeReorderOperations(this.getState().cellTextStyles, range, destinationOf),
        },
      ],
    });
  }

  public apply(state: TextStyleState, transaction: Transaction): TextStyleState | null {
    const operations = createInvertibleProjectedOperations(
      state.cellTextStyles,
      transaction.operations as Operation[],
      (matrix, operation) => createCellFormatOperation(matrix, operation, transaction.pluginKey === pluginKey),
    );
    if (operations.length === 0) return null;
    MatrixOT.apply(state.cellTextStyles, operations);
    return state;
  }
}
