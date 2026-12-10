import {
  defineSheetCommand, forEachSheetCommandCell, normalizeSheetCommandRange,
  planSheetRangeCellUpdates, type SheetRangeInput,
} from '@searsuite/sear-assembly-commands';
import { type SheetCellTextStyle } from '@searsuite/sear-domain-cell-types';
import { type CSRMatrix } from '@searsuite/sear-domain-matrix';
import { createUpdateCellOTOperation, type UpdateCellOTOperation } from '@searsuite/sear-domain-ot';
import { SearError } from '@searsuite/sear-foundation-error';

/** Ordered wrap settings for inclusive ranges, including empty cells. */
export interface SheetSetRangeTextWrapInput {
  readonly ranges: readonly (SheetRangeInput & { readonly wrap: boolean })[];
}

/** Enable or disable automatic text wrapping for each range in one undoable edit. */
export const SetRangeTextWrapCommand = defineSheetCommand<SheetSetRangeTextWrapInput>('range.setTextWrap');

/** Plans cell-style changes against earlier edits in the same batch. */
export function planTextWrapOperations(input: SheetSetRangeTextWrapInput, styles: CSRMatrix<SheetCellTextStyle | null>) {
  const dimensions = { getRowCount: () => styles.shape[0], getColumnCount: () => styles.shape[1] };
  return planSheetRangeCellUpdates(
    input.ranges,
    (row, column) => styles.getItem(row, column),
    (entry, read) => {
      if (typeof entry.wrap !== 'boolean') throw new SearError('Specify wrap as true or false.');
      const range = normalizeSheetCommandRange(entry, dimensions);
      const operations: UpdateCellOTOperation<SheetCellTextStyle>[] = [];
      forEachSheetCommandCell(range, (row, column) => {
        const previous = read(row, column);
        if ((previous?.wrap ?? false) === entry.wrap) return;
        const next = { ...previous };
        // Dropping the last override restores the sparse default.
        if (entry.wrap) next.wrap = true;
        else delete next.wrap;
        const value = Object.keys(next).length ? next : null;
        operations.push(createUpdateCellOTOperation([row, column], value, previous));
      });
      return operations;
    },
  );
}
