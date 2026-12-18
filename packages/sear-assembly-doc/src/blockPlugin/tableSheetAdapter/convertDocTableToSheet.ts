import { CellType, type CellMatrixElement } from '@searsuite/sear-domain-cell-types';
import {
  DocTableAttribute,
  DocTableCellAttribute,
  DocTableNodeType,
  readTableCellSpan,
  type ReadonlyDocNodeSchema,
  type TableAttrs,
  type TableAxisCSR,
} from '@searsuite/sear-domain-doc';
import { SheetMatrix, cloneCellMatrixElement } from '@searsuite/sear-domain-sheet';
import { SearError } from '@searsuite/sear-foundation-error';
import { CellMergeMatrix, type SheetCellMerge } from '@searsuite/sear-plugin-cell-merge';

interface SpanningCell {
  readonly startColumn: number;
  readonly endColumn: number;
  readonly endRow: number;
}

/** Source child indexes for a projected Sheet anchor. */
export interface DocTableCellAddress {
  readonly row: number;
  readonly column: number;
}

/** Visits logical anchors using the same span traversal for shape and projections. */
export function visitDocTableCells(
  table: ReadonlyDocNodeSchema,
  visit?: (row: number, column: number, sourceColumn: number, cell: ReadonlyDocNodeSchema, endRow: number, endColumn: number) => void,
): [number, number] {
  if (table.type !== DocTableNodeType.Table) {
    throw new SearError('Expected a Doc table for Sheet conversion.', { type: table.type });
  }
  const rows = table.content ?? [];
  let occupied: SpanningCell[] = [];
  let columns = 0;

  rows.forEach((row, rowIndex) => {
    if (row.type !== DocTableNodeType.Row && row.type !== DocTableNodeType.HeaderRow) {
      throw new SearError('Expected a Doc table row.', { row: rowIndex, type: row.type });
    }

    const carried = occupied.filter((cell) => cell.endRow >= rowIndex);
    occupied = [...carried];
    let next = 0;
    let column = 0;
    for (const [sourceColumn, cell] of (row.content ?? []).entries()) {
      if (cell.type !== DocTableNodeType.Cell) {
        throw new SearError('Expected a Doc table cell.', { row: rowIndex, type: cell.type });
      }
      const { [DocTableCellAttribute.ColumnSpan]: width, [DocTableCellAttribute.RowSpan]: height } = readTableCellSpan(
        cell.attrs,
      );
      // Carried spans are sorted. Jump over each intersecting interval as a whole.
      while (next < carried.length && carried[next].startColumn < column + width) {
        column = carried[next++].endColumn + 1;
      }

      const nextColumn = column + width;
      if (!Number.isSafeInteger(nextColumn)) {
        throw new SearError('Doc table exceeds the Sheet matrix column range.', { row: rowIndex, column, width });
      }
      const endColumn = nextColumn - 1;
      // Match native table layout when an imported rowspan extends beyond the stored rows.
      const endRow = rowIndex + Math.min(height, rows.length - rowIndex) - 1;
      if (endRow > rowIndex) occupied.push({ startColumn: column, endColumn, endRow });
      visit?.(rowIndex, column, sourceColumn, cell, endRow, endColumn);
      column = nextColumn;
    }
    occupied.sort((left, right) => left.startColumn - right.startColumn);
    columns = Math.max(columns, column);
  });

  return [rows.length, columns];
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
  const shape = visitDocTableCells(table, (rowIndex, column, sourceColumn, cell, endRow, endColumn) => {
    if (endRow > rowIndex || endColumn > column) {
      merges.push([rowIndex, column, { endRow, endColumn }]);
    }
    cellAddresses.get(rowIndex)!.set(column, { row: rowIndex, column: sourceColumn });
    if (cell.content?.length) {
      values.push([rowIndex, column, { type: CellType.RichText, value: cloneCellMatrixElement(cell.content) }]);
    }
  });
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
