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
import { SheetHorizontalAlignment, assertSheetHorizontalAlignment } from '@searsuite/sear-domain-cell-types';
import { createUpdateCellOTOperation, type UpdateCellOTOperation } from '@searsuite/sear-domain-ot';

/** Public command for setting horizontal alignment in a range. */
export const SetRangeAlignmentCommand = defineSheetCommand<SheetSetRangeAlignmentInput>('range.setAlignment');

/** Public input for setting horizontal alignment in one or more ranges. */
type SheetAlignmentRangeEdit = SheetRangeInput & { readonly alignment: SheetHorizontalAlignment };

/** An ordered batch of independently styled ranges. */
export interface SheetSetRangeAlignmentInput {
  readonly alignments: readonly SheetAlignmentRangeEdit[];
}

/** State access required by the horizontal alignment command. */
export interface SheetHorizontalAlignmentCommandDataSource extends SheetCommandRangeDimensions {
  readonly target: PluginKey;
  readCellAlignment(row: number, column: number): SheetHorizontalAlignment | null;
}

type SheetHorizontalAlignmentReader = SheetCommandRangeDimensions &
  Pick<SheetHorizontalAlignmentCommandDataSource, 'readCellAlignment'>;

/** Registers the horizontal alignment command owned by SheetAlignmentPlugin. */
export function registerSheetHorizontalAlignmentCommand(
  commands: SheetCommandBus,
  dataSource: SheetHorizontalAlignmentCommandDataSource,
): void {
  commands.register(
    SetRangeAlignmentCommand,
    (input) =>
      new TransactionPipelineCommand(
        SetRangeAlignmentCommand.id,
        createSheetTransaction(dataSource.target, createSetRangeAlignmentOperations(input, dataSource)),
      ),
  );
}

/** Creates sparse UpdateCell operations for horizontal alignment. */
export function createSetRangeAlignmentOperations(
  input: SheetSetRangeAlignmentInput,
  dataSource: SheetHorizontalAlignmentReader,
): UpdateCellOTOperation<SheetHorizontalAlignment>[] {
  return planSheetRangeCellUpdates(
    input.alignments,
    (row, column) => dataSource.readCellAlignment(row, column),
    (entry, read) => {
      assertSheetHorizontalAlignment(entry.alignment);
      const range = normalizeSheetCommandRange(entry, dataSource);
      const value = entry.alignment === SheetHorizontalAlignment.Left ? null : entry.alignment;
      const operations: UpdateCellOTOperation<SheetHorizontalAlignment>[] = [];
      forEachSheetCommandCell(range, (row, column) => {
        operations.push(createUpdateCellOTOperation([row, column], value, read(row, column)));
      });
      return operations;
    },
  );
}
