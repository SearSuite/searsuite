import { SearError } from '@searsuite/sear-foundation-error';

import { columnIndexToLabel, columnLabelToIndex } from './SpreadsheetColumn';

/** Zero-based coordinates and absolute-axis markers in an A1 reference. */
export interface ParsedCellRef {
  row: number;
  col: number;
  absRow: boolean;
  absCol: boolean;
}

/** Parses a complete A1 cell reference, returning null for invalid coordinates. */
export function parseCellRef(reference: string): ParsedCellRef | null {
  const match = /^(\$?)([A-Za-z]+)(\$?)([1-9][0-9]*)$/.exec(reference);
  if (!match || match[0].length !== reference.length) return null;

  const rowNumber = Number(match[4]);
  const col = columnLabelToIndex(match[2]!);
  if (!Number.isSafeInteger(rowNumber) || !Number.isSafeInteger(col + 1)) return null;
  return { row: rowNumber - 1, col, absRow: match[3] === '$', absCol: match[1] === '$' };
}

/** Formats zero-based coordinates as an A1 cell reference. */
export function toCellRef(row: number, col: number, absRow = false, absCol = false): string {
  if (!Number.isSafeInteger(row + 1) || row < 0 || !Number.isSafeInteger(col + 1) || col < 0) {
    throw new SearError('A1 cell coordinates must be non-negative integers with safe one-based indices.', { row, col });
  }
  return `${absCol ? '$' : ''}${columnIndexToLabel(col)}${absRow ? '$' : ''}${row + 1}`;
}

/** Formats a sheet name for a formula reference, preserving the original characters. */
export function quoteWorkbookSheetName(name: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return name;
  return `'${name.replace(/'/g, "''")}'`;
}
