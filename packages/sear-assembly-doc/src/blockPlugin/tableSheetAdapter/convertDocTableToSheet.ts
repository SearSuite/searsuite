import { CellType, type CellMatrixElement } from '@searsuite/sear-domain-cell-types';
import {
  DocTableAttribute,
  resolveDocTableGrid,
  type ReadonlyDocNodeSchema,
  type TableAttrs,
  type TableAxisCSR,
} from '@searsuite/sear-domain-doc';
import { SheetMatrix, cloneCellMatrixElement } from '@searsuite/sear-domain-sheet';
import { CellMergeMatrix, type SheetCellMerge } from '@searsuite/sear-plugin-cell-merge';

/** Source child indexes for a projected Sheet anchor. */
export interface DocTableCellAddress {
  readonly row: number;
  readonly column: number;
}

/** Places source anchors in logical grid coordinates and builds independent sparse matrices. */
export function convertDocTableToSheet(table: ReadonlyDocNodeSchema): {
  readonly sheetMatrix: SheetMatrix;
  readonly cellMergeMatrix: CellMergeMatrix;
  readonly rowSizes: TableAxisCSR | undefined;
  readonly columnSizes: TableAxisCSR | undefined;
  readonly cellAddresses: ReadonlyMap<number, ReadonlyMap<number, DocTableCellAddress>>;
} {
  const values: [number, number, CellMatrixElement][] = [];
  const merges: [number, number, SheetCellMerge][] = [];
  const cellAddresses = new Map<number, Map<number, DocTableCellAddress>>();
  for (let row = 0; row < (table.content?.length ?? 0); row++) cellAddresses.set(row, new Map());
  const grid = resolveDocTableGrid(table);
  const shape: [number, number] = [grid.rows.length, grid.columns];
  for (const row of grid.rows) {
    for (const placement of row.cells) {
      const { row: rowIndex, start: column, end, endRow, childIndex: sourceColumn } = placement;
      const cell = table.content![rowIndex].content![sourceColumn];
      if (endRow > rowIndex + 1 || end > column + 1) {
        merges.push([rowIndex, column, { endRow: endRow - 1, endColumn: end - 1 }]);
      }
      cellAddresses.get(rowIndex)!.set(column, { row: rowIndex, column: sourceColumn });
      if (cell.content?.length) {
        values.push([rowIndex, column, { type: CellType.RichText, value: cloneCellMatrixElement(cell.content) }]);
      }
    }
  }
  const cellMergeMatrix = new CellMergeMatrix(undefined, shape);
  for (const [row, column, merge] of merges) cellMergeMatrix.setItem(row, column, merge);
  const attrs = table.attrs as TableAttrs | undefined;
  return {
    sheetMatrix: SheetMatrix.fromRowEntries(shape, values),
    cellMergeMatrix,
    rowSizes: cloneCellMatrixElement(attrs?.[DocTableAttribute.RowHeights]),
    columnSizes: cloneCellMatrixElement(attrs?.[DocTableAttribute.ColumnWidths]),
    cellAddresses,
  };
}
