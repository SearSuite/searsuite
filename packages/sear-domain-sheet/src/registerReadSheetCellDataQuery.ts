import { cloneCellMatrixElement, type SheetMatrix } from './SheetMatrix';
import { ReadSheetCellDataQuery } from './ReadSheetCellDataQuery';
import { type SheetCellDataReader } from './SheetCellDataReader';
import { type SheetDataQueryRegistry } from './SheetDataQueryRegistry';

/** Registers the live, read-only cell-data projection owned by SheetDataPlugin. */
export function registerReadSheetCellDataQuery(queries: SheetDataQueryRegistry, read: () => SheetMatrix): void {
  const reader: SheetCellDataReader = {
    get shape() {
      return [...read().shape];
    },
    getItem(row, column) {
      const cell = read().getItem(row, column);
      return cell ? cloneCellMatrixElement(cell) : null;
    },
    summarizeRange(startRow, startColumn, endRow, endColumn) {
      let sum = 0;
      let numericCount = 0;
      let nonEmptyCount = 0;
      read().forEachStoredInRange(startRow, startColumn, endRow, endColumn, ({ value }) => {
        if (value === null || value === undefined || value === '') return;
        nonEmptyCount++;
        if (typeof value === 'number' && Number.isFinite(value)) {
          sum += value;
          numericCount++;
        }
      });
      return { sum, numericCount, nonEmptyCount };
    },
    someStoredInRange(startRow, startColumn, endRow, endColumn, predicate) {
      return read().someStoredInRange(startRow, startColumn, endRow, endColumn, (cell, row, column) =>
        predicate(cloneCellMatrixElement(cell), row, column));
    },
    forEachStoredInRange(startRow, startColumn, endRow, endColumn, visit) {
      read().forEachStoredInRange(startRow, startColumn, endRow, endColumn, (cell, row, column) => {
        visit(cloneCellMatrixElement(cell), row, column);
      });
    },
  };
  queries.register(ReadSheetCellDataQuery, () => reader);
}
