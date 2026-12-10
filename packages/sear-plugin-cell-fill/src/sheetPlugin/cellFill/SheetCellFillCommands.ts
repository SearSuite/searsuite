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
import { createUpdateCellOTOperation, type UpdateCellOTOperation } from '@searsuite/sear-domain-ot';
import { assertSheetCellFill, type SheetCellFill } from '../../CellFillMatrix';

/** Public command for setting or clearing cell fill in a range. */
export const SetRangeCellFillCommand = defineSheetCommand<SheetSetRangeCellFillInput>('range.setCellFill');

/** Public input for setting or clearing cell fill in a range. */
type SheetCellFillRangeEdit = SheetRangeInput & { readonly fill: SheetCellFill | null };

/** An ordered batch of independently styled ranges. */
export interface SheetSetRangeCellFillInput {
  readonly fills: readonly SheetCellFillRangeEdit[];
}

/** State access required by the cell-fill command. */
export interface SheetCellFillCommandDataSource extends SheetCommandRangeDimensions {
  readonly target: PluginKey;
  readCellFill(row: number, column: number): SheetCellFill | null;
}

/** Registers the cell-fill command owned by SheetCellFillPlugin. */
export function registerSheetCellFillCommand(
  commands: SheetCommandBus,
  dataSource: SheetCellFillCommandDataSource,
): void {
  commands.register(
    SetRangeCellFillCommand,
    (input) =>
      new TransactionPipelineCommand(
        SetRangeCellFillCommand.id,
        createSheetTransaction(dataSource.target, createSetRangeCellFillOperations(input, dataSource)),
      ),
  );
}

/** Creates sparse update operations for a cell-fill range. */
export function createSetRangeCellFillOperations(
  input: SheetSetRangeCellFillInput,
  dataSource: SheetCellFillCommandDataSource,
): UpdateCellOTOperation<SheetCellFill>[] {
  return planSheetRangeCellUpdates(
    input.fills,
    (row, column) => dataSource.readCellFill(row, column),
    (entry, read) => {
      if (entry.fill !== null) assertSheetCellFill(entry.fill);
      const range = normalizeSheetCommandRange(entry, dataSource);
      const value = entry.fill;
      const operations: UpdateCellOTOperation<SheetCellFill>[] = [];
      forEachSheetCommandCell(range, (row, column) => {
        operations.push(createUpdateCellOTOperation([row, column], value, read(row, column)));
      });
      return operations;
    },
  );
}
