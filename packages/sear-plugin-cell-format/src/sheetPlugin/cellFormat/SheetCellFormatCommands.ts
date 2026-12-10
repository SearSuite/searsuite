import {
  createSheetTransaction,
  planSheetRangeCellUpdates,
  forEachSheetCommandCell,
  normalizeSheetCommandRange,
  type SheetCommandRangeDimensions,
  defineSheetCommand,
  SheetCommandBus,
  TransactionPipelineCommand,
  type SheetRangeInput,
} from '@searsuite/sear-assembly-commands';
import { type PluginKey } from '@searsuite/sear-assembly-plugin';
import { adjustCellFormatDecimalPlaces, type CellFormat, normalizeCellFormat } from '@searsuite/sear-domain-cell-types';
import { createUpdateCellOTOperation, type UpdateCellOTOperation } from '@searsuite/sear-domain-ot';

/** Public command for setting or clearing the number format of a cell range. */
export const SetRangeCellFormatCommand = defineSheetCommand<SheetSetRangeCellFormatInput>('range.setCellFormat');

/** Public command for increasing or decreasing a range's visible decimal places. */
export const AdjustRangeCellFormatDecimalPlacesCommand = defineSheetCommand<SheetAdjustRangeCellFormatDecimalsInput>(
  'range.adjustCellFormatDecimalPlaces',
);

/** Input accepted by SetRangeCellFormatCommand. */
type SheetCellFormatRangeEdit = SheetRangeInput & { readonly format: CellFormat | null };

/** An ordered batch of independently styled ranges. */
export interface SheetSetRangeCellFormatInput {
  readonly formats: readonly SheetCellFormatRangeEdit[];
}

/** Input accepted by AdjustRangeCellFormatDecimalPlacesCommand. */
type DecimalRangeEdit = SheetRangeInput & { readonly delta: number };
export interface SheetAdjustRangeCellFormatDecimalsInput {
  readonly adjustments: readonly DecimalRangeEdit[];
}

/** State access required by the cell-format command. */
export interface SheetCellFormatCommandDataSource extends SheetCommandRangeDimensions {
  readonly target: PluginKey;
  readCellFormat(row: number, column: number): CellFormat | null;
}

/** Registers the command owned by SheetCellFormatPlugin. */
export function registerSheetCellFormatCommand(
  commands: SheetCommandBus,
  dataSource: SheetCellFormatCommandDataSource,
): void {
  commands.register(
    SetRangeCellFormatCommand,
    (input) =>
      new TransactionPipelineCommand(
        SetRangeCellFormatCommand.id,
        createSheetTransaction(dataSource.target, createSetRangeCellFormatOperations(input, dataSource)),
      ),
  );
  commands.register(
    AdjustRangeCellFormatDecimalPlacesCommand,
    (input) =>
      new TransactionPipelineCommand(
        AdjustRangeCellFormatDecimalPlacesCommand.id,
        createSheetTransaction(dataSource.target, createAdjustCellFormatDecimalOperations(input, dataSource)),
      ),
  );
}

/** Creates sparse MatrixOT updates for one format range. */
export function createSetRangeCellFormatOperations(
  input: SheetSetRangeCellFormatInput,
  dataSource: SheetCellFormatCommandDataSource,
): UpdateCellOTOperation<CellFormat>[] {
  return planSheetRangeCellUpdates(
    input.formats,
    (row, column) => dataSource.readCellFormat(row, column),
    (entry, read) => {
      const range = normalizeSheetCommandRange(entry, dataSource);
      const value = entry.format === null ? null : normalizeCellFormat(entry.format);
      const operations: UpdateCellOTOperation<CellFormat>[] = [];
      forEachSheetCommandCell(range, (row, column) => {
        operations.push(createUpdateCellOTOperation([row, column], value, read(row, column)));
      });
      return operations;
    },
  );
}

/** Creates sparse MatrixOT updates for a decimal-place adjustment. */
export function createAdjustCellFormatDecimalOperations(
  input: SheetAdjustRangeCellFormatDecimalsInput,
  dataSource: SheetCellFormatCommandDataSource,
): UpdateCellOTOperation<CellFormat>[] {
  return planSheetRangeCellUpdates(
    input.adjustments,
    (row, column) => dataSource.readCellFormat(row, column),
    (entry, read) => {
      const range = normalizeSheetCommandRange(entry, dataSource);
      const delta = Number.isFinite(entry.delta) ? Math.trunc(entry.delta) : 0;
      const operations: UpdateCellOTOperation<CellFormat>[] = [];
      forEachSheetCommandCell(range, (row, column) => {
        const previous = read(row, column);
        operations.push(
          createUpdateCellOTOperation([row, column], adjustCellFormatDecimalPlaces(previous, delta), previous),
        );
      });
      return operations;
    },
  );
}
