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
import { SheetVerticalAlignment, assertSheetVerticalAlignment } from '@searsuite/sear-domain-cell-types';
import { createUpdateCellOTOperation, type UpdateCellOTOperation } from '@searsuite/sear-domain-ot';

/** Public command for setting vertical alignment in a range. */
export const SetRangeVerticalAlignmentCommand =
  defineSheetCommand<SheetSetRangeVerticalAlignmentInput>('range.setVerticalAlignment');

/** Public input for setting vertical alignment in a range. */
type SheetVerticalAlignmentRangeEdit = SheetRangeInput & { readonly verticalAlignment: SheetVerticalAlignment };

/** An ordered batch of independently styled ranges. */
export interface SheetSetRangeVerticalAlignmentInput {
  readonly alignments: readonly SheetVerticalAlignmentRangeEdit[];
}

/** State access required by the vertical alignment command. */
export interface SheetVerticalAlignmentCommandDataSource extends SheetCommandRangeDimensions {
  readonly target: PluginKey;
  readCellVerticalAlignment(row: number, column: number): SheetVerticalAlignment | null;
}

type SheetVerticalAlignmentReader = SheetCommandRangeDimensions &
  Pick<SheetVerticalAlignmentCommandDataSource, 'readCellVerticalAlignment'>;

/** Registers the vertical alignment command owned by SheetVerticalAlignmentPlugin. */
export function registerSheetVerticalAlignmentCommand(
  commands: SheetCommandBus,
  dataSource: SheetVerticalAlignmentCommandDataSource,
): void {
  commands.register(
    SetRangeVerticalAlignmentCommand,
    (input) =>
      new TransactionPipelineCommand(
        SetRangeVerticalAlignmentCommand.id,
        createSheetTransaction(dataSource.target, createSetRangeVerticalAlignmentOperations(input, dataSource)),
      ),
  );
}

/** Creates sparse UpdateCell operations for vertical alignment. */
export function createSetRangeVerticalAlignmentOperations(
  input: SheetSetRangeVerticalAlignmentInput,
  dataSource: SheetVerticalAlignmentReader,
  implicitAlignment: SheetVerticalAlignment | null = SheetVerticalAlignment.Center,
): UpdateCellOTOperation<SheetVerticalAlignment>[] {
  return planSheetRangeCellUpdates(
    input.alignments,
    (row, column) => dataSource.readCellVerticalAlignment(row, column),
    (entry, read) => {
      assertSheetVerticalAlignment(entry.verticalAlignment);
      const range = normalizeSheetCommandRange(entry, dataSource);
      const value = entry.verticalAlignment === implicitAlignment ? null : entry.verticalAlignment;
      const operations: UpdateCellOTOperation<SheetVerticalAlignment>[] = [];
      forEachSheetCommandCell(range, (row, column) => {
        operations.push(createUpdateCellOTOperation([row, column], value, read(row, column)));
      });
      return operations;
    },
  );
}
