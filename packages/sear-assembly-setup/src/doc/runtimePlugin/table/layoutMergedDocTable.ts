import {
  DocTableCellAttribute,
  readTableCellSpan,
  type LayoutLine,
  type RichDocNode,
  type RichTextBlockBox,
} from '@searsuite/sear-domain-doc';
import { type DocBlockContentLayout, type DocBlockLayoutInput } from '../../DocBlockLayoutRegistry';

interface ColumnRange {
  readonly start: number;
  readonly end: number;
}

interface CellPlacement extends ColumnRange {
  readonly node: RichDocNode;
  readonly childIndex: number;
  readonly endRow: number;
}

function placeCells(rows: readonly RichDocNode[]) {
  let columns = 1;
  let occupied: readonly CellPlacement[] = [];
  const placements = rows.map((row, rowIndex) => {
    const carried = occupied.filter((cell) => cell.endRow > rowIndex);
    let column = 0;
    let next = 0;
    const cells = row.content.map((node, childIndex): CellPlacement => {
      const { [DocTableCellAttribute.ColumnSpan]: width, [DocTableCellAttribute.RowSpan]: height } = readTableCellSpan(
        node.attrs,
      );
      // Advance over occupied column ranges without expanding a span into individual slots.
      while (next < carried.length && carried[next].start < column + width) {
        column = carried[next++].end;
      }
      const start = column;
      column += width;
      return { node, childIndex, start, end: column, endRow: Math.min(rows.length, rowIndex + height) };
    });
    occupied = [...carried, ...cells].sort((left, right) => left.start - right.start);
    const gaps: ColumnRange[] = [];
    let end = 0;
    for (const range of occupied) {
      if (end < range.start) gaps.push({ start: end, end: range.start });
      end = range.end;
    }
    columns = Math.max(columns, end);
    return { cells, gaps, end };
  });
  return { placements, columns };
}

/** Measures and positions each merge anchor directly from the source table tree. */
export function layoutMergedDocTable(input: DocBlockLayoutInput): DocBlockContentLayout {
  const { placements, columns } = placeCells(input.node.content);
  const columnWidth = Math.max(1, input.width) / columns;
  const lines: LayoutLine[] = [];
  const boxes: RichTextBlockBox[] = [];
  const rowTops = new Array<number>(placements.length + 1).fill(0);
  const measuredRows = placements.map(({ cells }, rowIndex) => {
    const top = rowTops[rowIndex];
    const measured = cells.map((cell) => {
      const path = [rowIndex, cell.childIndex];
      const layout = input.layoutChild(cell.node, path, columnWidth * (cell.end - cell.start));
      // Each anchor constrains the bottom of the last row it covers. Earlier rows keep their own sizing.
      rowTops[cell.endRow] = Math.max(rowTops[cell.endRow], top + layout.height);
      return { cell, path, layout };
    });
    rowTops[rowIndex + 1] = Math.max(rowTops[rowIndex + 1], top + 32);
    return measured;
  });

  const cellBox = (range: ColumnRange, row: number, endRow: number): RichTextBlockBox => ({
    x: range.start * columnWidth,
    y: rowTops[row],
    width: (range.end - range.start) * columnWidth,
    height: rowTops[endRow] - rowTops[row],
    borderColor: '#b8c1c9',
    borderWidth: 1,
    // Right and bottom borders cover shared edges, including where other cells meet a spanning cell.
    borderEdges: { left: range.start === 0, top: row === 0 },
  });

  measuredRows.forEach((measured, rowIndex) => {
    for (const { cell, path, layout } of measured) {
      const box = cellBox(cell, rowIndex, cell.endRow);
      const backgroundColor = cell.node.attrs['backgroundColor'];
      boxes.push({
        ...box,
        contentPath: [...input.path, ...path],
        ...(typeof backgroundColor === 'string' && backgroundColor ? { backgroundColor } : {}),
      });
      for (const line of layout.lines) lines.push({ ...line, x: box.x + line.x, y: box.y + line.y });
      for (const child of layout.boxes ?? []) boxes.push({ ...child, x: box.x + child.x, y: box.y + child.y });
    }
    const { gaps, end } = placements[rowIndex];
    for (const gap of gaps) boxes.push(cellBox(gap, rowIndex, rowIndex + 1));
    if (end < columns) boxes.push(cellBox({ start: end, end: columns }, rowIndex, rowIndex + 1));
  });

  return { lines, boxes, height: Math.max(32, rowTops[placements.length]) };
}
