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

export const MaxSheetTextIndent = 15;

export interface SheetSetRangeTextIndentInput {
  readonly ranges: readonly (SheetRangeInput & { readonly indent: number | 'increase' | 'decrease' })[];
}

/** Apply a fixed indent or adjust each cell relative to its current indent. */
export const SetRangeTextIndentCommand = defineSheetCommand<SheetSetRangeTextIndentInput>('range.setTextIndent');

/** Plans cell-style changes against earlier edits in the same batch. */
export function planTextWrapOperations(input: SheetSetRangeTextWrapInput, styles: CSRMatrix<SheetCellTextStyle | null>) {
  return planTextStyleOperations(input.ranges, styles, (entry, previous) => {
    if (typeof entry.wrap !== 'boolean') throw new SearError('Specify wrap as true or false.');
    if ((previous?.wrap ?? false) === entry.wrap) return previous;
    const next = { ...previous };
    if (entry.wrap) next.wrap = true;
    else delete next.wrap;
    return next;
  });
}

export function planTextIndentOperations(input: SheetSetRangeTextIndentInput, styles: CSRMatrix<SheetCellTextStyle | null>) {
  return planTextStyleOperations(input.ranges, styles, (entry, previous) => {
    const current = previous?.indent ?? 0;
    const indent = entry.indent === 'increase' ? Math.min(MaxSheetTextIndent, current + 1)
      : entry.indent === 'decrease' ? Math.max(0, current - 1) : entry.indent;
    if (!Number.isInteger(indent) || indent < 0 || indent > MaxSheetTextIndent) {
      throw new SearError(`Specify an indent from 0 to ${MaxSheetTextIndent}.`);
    }
    if (indent === current) return previous;
    const next = { ...previous };
    if (indent > 0) next.indent = indent;
    else delete next.indent;
    return next;
  });
}

function planTextStyleOperations<T extends SheetRangeInput>(
  ranges: readonly T[],
  styles: CSRMatrix<SheetCellTextStyle | null>,
  update: (entry: T, previous: SheetCellTextStyle | null) => SheetCellTextStyle | null,
) {
  const dimensions = { getRowCount: () => styles.shape[0], getColumnCount: () => styles.shape[1] };
  return planSheetRangeCellUpdates(
    ranges,
    (row, column) => styles.getItem(row, column),
    (entry, read) => {
      const range = normalizeSheetCommandRange(entry, dimensions);
      const operations: UpdateCellOTOperation<SheetCellTextStyle>[] = [];
      forEachSheetCommandCell(range, (row, column) => {
        const previous = read(row, column);
        const next = update(entry, previous ?? null);
        if (next === previous) return;
        const value = next && Object.keys(next).length ? next : null;
        operations.push(createUpdateCellOTOperation([row, column], value, previous));
      });
      return operations;
    },
  );
}
