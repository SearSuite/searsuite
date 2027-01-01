import { defineSheetQuery, type SheetRangeBounds } from '@searsuite/sear-assembly-commands';
import type { SheetCellDataReader, SheetRowVisibility } from '@searsuite/sear-domain-sheet';
import type { SheetSelectionOptions } from './SheetSelectionOptions';

export interface SheetSelectionStats {
  readonly sum: number;
  readonly numericCount: number;
  readonly nonEmptyCount: number;
}

export const GetSelectionStats = defineSheetQuery<void, SheetSelectionStats>('sheet.selection.stats');

/** Count each visible coordinate once. Never materialize full row/column selections. */
export function summarizeSelection(
  ranges: readonly SheetRangeBounds[],
  cells: SheetCellDataReader | null,
  results: ReturnType<NonNullable<SheetSelectionOptions['results']>>,
  visibility: SheetRowVisibility | null,
): SheetSelectionStats {
  let sum = 0;
  let numericCount = 0;
  let nonEmptyCount = 0;
  ranges.forEach(({ start, end }, index) => {
    const add = (row: number, column: number, value: unknown): void => {
      if (visibility?.active && visibility.isRowFiltered(row)) return;
      for (let i = 0; i < index; i++) {
        const prior = ranges[i]!;
        if (row >= prior.start[0] && row <= prior.end[0] && column >= prior.start[1] && column <= prior.end[1]) return;
      }
      while (Array.isArray(value)) value = value[0];
      if (value == null || value === '') return;
      nonEmptyCount++;
      if (typeof value === 'number' && Number.isFinite(value)) {
        sum += value;
        numericCount++;
      }
    };
    cells?.forEachStoredInRange?.(start[0], start[1], end[0], end[1], (cell, row, col) =>
      add(row, col, cell.formula ? results?.getFormulaResult(row, col) : cell.value));
    results?.forEachFormulaResultInRange?.(start[0], start[1], end[0], end[1], (row, col) => {
      if (!cells?.getItem(row, col)) add(row, col, results.getFormulaResult(row, col));
    });
  });
  return { sum, numericCount, nonEmptyCount };
}
