import { createSheetTransaction } from '@searsuite/sear-assembly-commands';
import { type Transaction } from '@searsuite/sear-domain-transaction';
import { type SheetClipboardDataSource } from './SheetClipboardContracts';
import { type SheetClipboardRangeInput } from './SheetClipboardCommands';
import { createClearFormatOperations, createClearOperations } from './SheetClipboardOperations';
import { SheetClipboardError, SheetClipboardErrorCode } from './SheetClipboardErrors';
import { resolveRange } from './SheetClipboardRanges';

/** Validates the occupied source before capturing or planning a cut. */
export function assertSheetCutAllowed(range: SheetClipboardRangeInput, source: SheetClipboardDataSource): void {
  if (!source.validateCutCell) return;
  for (let row = range.start[0]; row <= range.end[0]; row++) {
    for (let column = range.start[1]; column <= range.end[1]; column++) {
      if (!source.readCell(row, column) && !source.readCopyCell?.(row, column)) continue;
      const result = source.validateCutCell(row, column);
      if (result.reject)
        throw new SheetClipboardError(
          SheetClipboardErrorCode.InputRejected,
          result.message ?? 'Cut source is protected.',
          { source: [row, column] },
        );
    }
  }
}

/** Plans the source-owner changes for an atomic cut, without publishing state. */
export function planSheetCutClearTransactions(input: SheetClipboardRangeInput, source: SheetClipboardDataSource): readonly Transaction[] {
  const range = resolveRange(input, source);
  assertSheetCutAllowed(range, source);
  const transactions = [
    createSheetTransaction(source.target, createClearOperations(range, source)),
    createSheetTransaction(source.formatTarget, createClearFormatOperations(range, source)),
  ];
  source.clearOwnerFormats?.(range).forEach(({ target, operations }) => {
    if (operations.length && target !== source.target) transactions.push(createSheetTransaction(target, [...operations]));
  });
  source.clearOwnerData?.(range).forEach(({ target, operations }) => {
    if (operations.length && target !== source.target) transactions.push(createSheetTransaction(target, [...operations]));
  });
  const merges = source.planClearMergedRanges?.(range);
  if (merges?.operations.length) transactions.push(createSheetTransaction(merges.target, [...merges.operations]));
  return transactions;
}
