import { type CellMatrixElement } from './SheetMatrix';

/** Read-only live cell-data projection exposed by SheetDataPlugin. */
export interface SheetCellDataReader {
  readonly shape: readonly number[];
  getItem(row: number, column: number): CellMatrixElement | null;
  /** Summarizes stored values in an inclusive range. Only finite numbers contribute to the sum and numeric count. */
  summarizeRange?(
    startRow: number,
    startColumn: number,
    endRow: number,
    endColumn: number,
  ): { readonly sum: number; readonly numericCount: number; readonly nonEmptyCount: number };
  /** Tests isolated stored cells in row-major order until the predicate returns true. */
  someStoredInRange?(
    startRow: number,
    startColumn: number,
    endRow: number,
    endColumn: number,
    predicate: (cell: CellMatrixElement, row: number, column: number) => boolean,
  ): boolean;
  forEachStoredInRange?(
    startRow: number,
    startColumn: number,
    endRow: number,
    endColumn: number,
    visit: (cell: CellMatrixElement, row: number, column: number) => void,
  ): void;
}
