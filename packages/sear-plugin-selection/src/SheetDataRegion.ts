import { defineSheetQuery, type SheetRangeBounds } from '@searsuite/sear-assembly-commands';
import type { SheetCellDataReader } from '@searsuite/sear-domain-sheet';
import type { SheetSelectionOptions } from './SheetSelectionOptions';

type Point = readonly [number, number];

/** Contiguous data around a cell, including projected array values and interior holes. */
export const GetSheetDataRegion = defineSheetQuery<Point, SheetRangeBounds | null>('sheet.selection.dataRegion');

export function sheetDataRegion(
  cells: SheetCellDataReader | null,
  [row, column]: Point,
  results: ReturnType<NonNullable<SheetSelectionOptions['results']>>,
): SheetRangeBounds | null {
  if (!cells) return null;
  const [rows, columns] = cells.shape;
  const occupied = (r: number, c: number): boolean => {
    if (r < 0 || c < 0 || r >= rows || c >= columns) return false;
    const cell = cells.getItem(r, c);
    return cell?.value != null || !!cell?.formula || results?.getFormulaResult(r, c) !== undefined;
  };
  if (row < 0 || column < 0 || row >= rows || column >= columns) return null;
  // A blank separating two blocks must not join them.
  if (!occupied(row, column) && !(occupied(row - 1, column) && occupied(row + 1, column) &&
      occupied(row, column - 1) && occupied(row, column + 1))) return null;

  let top = row;
  let bottom = row;
  let left = column;
  let right = column;
  const rowHasData = (r: number): boolean => {
    for (let c = left; c <= right; c++) if (occupied(r, c)) return true;
    return false;
  };
  const columnHasData = (c: number): boolean => {
    for (let r = top; r <= bottom; r++) if (occupied(r, c)) return true;
    return false;
  };
  for (;;) {
    const height = bottom - top;
    const width = right - left;
    if (top > 0 && rowHasData(top - 1)) top--;
    if (bottom + 1 < rows && rowHasData(bottom + 1)) bottom++;
    if (left > 0 && columnHasData(left - 1)) left--;
    if (right + 1 < columns && columnHasData(right + 1)) right++;
    if (bottom - top === height && right - left === width) return { start: [top, left], end: [bottom, right] };
  }
}
