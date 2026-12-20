import { SearError } from '@searsuite/sear-foundation-error';
import { DocTableCellAttribute, DocTableNodeType, type ReadonlyDocNodeSchema } from './RichDocSchema';
import { readTableCellSpan } from './TableCellNode';

/** An interval of logical columns, with an exclusive end. */
export interface DocTableColumnRange {
  readonly start: number;
  readonly end: number;
}

/** One source cell occupying a rectangular logical region. */
export interface DocTableGridCell extends DocTableColumnRange {
  readonly row: number;
  readonly childIndex: number;
  readonly endRow: number;
}

/** The source cells and unoccupied intervals in a logical row. */
export interface DocTableGridRow {
  readonly cells: readonly DocTableGridCell[];
  readonly gaps: readonly DocTableColumnRange[];
  readonly end: number;
}

/** The logical placement of table cells, including merged anchors and ragged rows. */
export interface DocTableGrid {
  readonly rows: readonly DocTableGridRow[];
  readonly columns: number;
  readonly hasSpans: boolean;
}

/** Resolves logical cell coordinates without expanding merged spans to individual slots. */
export function resolveDocTableGrid(table: ReadonlyDocNodeSchema): DocTableGrid {
  if (table.type !== DocTableNodeType.Table) throw new SearError('Expected a document table.');
  const sourceRows = table.content ?? [];
  let columns = 0;
  let hasSpans = false;
  let occupied: readonly DocTableGridCell[] = [];
  const rows = sourceRows.map((sourceRow, row) => {
    if (sourceRow.type !== DocTableNodeType.Row && sourceRow.type !== DocTableNodeType.HeaderRow) {
      throw new SearError('Expected a document table row.', { row });
    }
    const carried = occupied.filter((cell) => cell.endRow > row);
    let column = 0;
    let next = 0;
    const cells = (sourceRow.content ?? []).map((node, childIndex): DocTableGridCell => {
      if (node.type !== DocTableNodeType.Cell)
        throw new SearError('Expected a document table cell.', { row, childIndex });
      const { [DocTableCellAttribute.ColumnSpan]: width, [DocTableCellAttribute.RowSpan]: height } = readTableCellSpan(
        node.attrs,
      );
      hasSpans ||= width > 1 || height > 1;
      while (next < carried.length && carried[next].start < column + width) column = carried[next++].end;
      const start = column;
      column += width;
      if (!Number.isSafeInteger(column))
        throw new SearError('Document table exceeds the logical column range.', { row, column });
      return Object.freeze({ row, childIndex, start, end: column, endRow: Math.min(sourceRows.length, row + height) });
    });
    occupied = [...carried, ...cells].sort((left, right) => left.start - right.start);
    const gaps: DocTableColumnRange[] = [];
    let end = 0;
    for (const range of occupied) {
      if (end < range.start) gaps.push(Object.freeze({ start: end, end: range.start }));
      end = range.end;
    }
    columns = Math.max(columns, end);
    return Object.freeze({ cells: Object.freeze(cells), gaps: Object.freeze(gaps), end });
  });
  return Object.freeze({ rows: Object.freeze(rows), columns, hasSpans });
}
