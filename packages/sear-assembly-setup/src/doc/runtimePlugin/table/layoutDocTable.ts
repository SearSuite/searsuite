import {
  DocTableAttribute,
  DocTableCellAttribute,
  readTableCellSpan,
  parseRichTextParagraphSpacing,
  type LayoutLine,
  type RichDocNode,
  type RichTextBlockBox,
  type TableAttrs,
} from '@searsuite/sear-domain-doc';
import { createTableAxisDimensions } from '../../../createTableAxisDimensions';
import { type DocBlockContentLayout, type DocBlockLayoutInput } from '../../DocBlockLayoutRegistry';
import { horizontalScrollbarHeight } from '@searsuite/sear-render-node';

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
  let columns = 0;
  let hasSpans = false;
  let occupied: readonly CellPlacement[] = [];
  const placements = rows.map((row, rowIndex) => {
    const carried = occupied.filter((cell) => cell.endRow > rowIndex);
    let column = 0;
    let next = 0;
    const cells = row.content.map((node, childIndex): CellPlacement => {
      const { [DocTableCellAttribute.ColumnSpan]: width, [DocTableCellAttribute.RowSpan]: height } = readTableCellSpan(
        node.attrs,
      );
      hasSpans ||= width > 1 || height > 1;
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
  return { placements, columns, hasSpans };
}

/** Measures native table anchors using shared geometry for ordinary and merged cells. */
export function layoutDocTable(input: DocBlockLayoutInput): DocBlockContentLayout {
  const { placements, columns: logicalColumns, hasSpans } = placeCells(input.node.content);
  const attrs = input.node.attrs as TableAttrs;
  const rowData = attrs[DocTableAttribute.RowHeights];
  const columnData = attrs[DocTableAttribute.ColumnWidths];
  const columns = columnData ? logicalColumns : Math.max(1, logicalColumns);
  const defaultRowHeight = 32;
  const rowSizes = rowData && createTableAxisDimensions(rowData, placements.length, defaultRowHeight);
  const availableWidth = Math.max(0, input.width);
  const columnWidth = availableWidth / Math.max(1, columns);
  const columnSizes = columnData && createTableAxisDimensions(columnData, columns, columnWidth);
  const intrinsicWidth = columnSizes
    ? (columns ? columnSizes.getDimensionRightBoundaryByIndex(columns - 1) : 0)
    : availableWidth;
  const tableWidth = Math.min(availableWidth, intrinsicWidth);
  const scrollable = input.path.length === 1 && intrinsicWidth > tableWidth;
  const layoutWidth = scrollable ? intrinsicWidth : tableWidth;
  const columnScale = intrinsicWidth > layoutWidth ? layoutWidth / intrinsicWidth : 1;
  const columnBoundary = (column: number): number => {
    if (column === 0) return 0;
    if (column === columns) return layoutWidth;
    return columnSizes ? columnSizes.getDimensionRightBoundaryByIndex(column - 1) * columnScale : column * columnWidth;
  };
  const lines: LayoutLine[] = [];
  const boxes: RichTextBlockBox[] = [];
  const rowTops = new Array<number>(placements.length + 1).fill(0);
  const measuredRows = placements.map(({ cells }, rowIndex) => {
    const top = rowTops[rowIndex];
    const measured = cells.map((cell) => {
      const path = [rowIndex, cell.childIndex];
      const preferredHeight = rowSizes
        ? rowSizes.getDimensionRightBoundaryByIndex(cell.endRow - 1) - rowSizes.getDimensionLeftBoundaryByIndex(rowIndex)
        : undefined;
      const layout = input.layoutChild(
        cell.node,
        path,
        columnBoundary(cell.end) - columnBoundary(cell.start),
        undefined,
        preferredHeight,
      );
      // Each anchor constrains the bottom of the last row it covers. Earlier rows keep their own sizing.
      rowTops[cell.endRow] = Math.max(rowTops[cell.endRow], top + layout.height);
      return { cell, path, layout };
    });
    rowTops[rowIndex + 1] = Math.max(rowTops[rowIndex + 1], top + (rowSizes?.getItem(0, rowIndex) ?? defaultRowHeight));
    return measured;
  });

  const cellBox = (range: ColumnRange, row: number, endRow: number): RichTextBlockBox => ({
    x: columnBoundary(range.start),
    y: rowTops[row],
    width: columnBoundary(range.end) - columnBoundary(range.start),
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
    if (hasSpans) {
      if (end < columns) boxes.push(cellBox({ start: end, end: columns }, rowIndex, rowIndex + 1));
    } else {
      // Retain distinct empty slots in ordinary ragged rows.
      for (let column = end; column < columns; column++) {
        boxes.push({
          ...cellBox({ start: column, end: column + 1 }, rowIndex, rowIndex + 1),
          contentPath: [...input.path, rowIndex, column],
        });
      }
    }
  });

  const contentHeight = placements.length ? rowTops[placements.length] : defaultRowHeight;
  return {
    lines,
    boxes,
    height: contentHeight + (scrollable ? horizontalScrollbarHeight : 0),
    ...(columnSizes ? { width: tableWidth } : {}),
    ...(scrollable ? { horizontalViewport: { width: tableWidth, contentWidth: intrinsicWidth, contentHeight, offsetX: 0 } } : {}),
  };
}

/** A row gives its cells equal widths and adopts the tallest cell's height. */
export function layoutDocTableRow(input: DocBlockLayoutInput): DocBlockContentLayout {
  const columns = input.columns ?? Math.max(1, input.node.content.length);
  const columnWidth = Math.max(1, input.width) / columns;
  const cells = input.node.content.map((cell, index) => input.layoutChild(cell, index, columnWidth));
  const height = cells.reduce((max, cell) => Math.max(max, cell.height), 32);
  const lines: LayoutLine[] = [];
  const boxes: RichTextBlockBox[] = [];
  for (let column = 0; column < columns; column++) {
    const cell = cells[column];
    for (const line of cell?.lines ?? []) lines.push({ ...line, x: line.x + column * columnWidth });
    for (const box of cell?.boxes ?? []) boxes.push({ ...box, x: box.x + column * columnWidth });
    boxes.push({
      contentPath: [...input.path, column],
      x: column * columnWidth,
      y: 0,
      width: columnWidth,
      height,
      borderColor: '#b8c1c9',
      borderWidth: 1,
      // The preceding cell/row owns each internal edge.
      borderEdges: { left: column === 0, top: input.path.at(-1) === 0 },
      ...(input.node.content[column]?.attrs['backgroundColor'] &&
      typeof input.node.content[column].attrs['backgroundColor'] === 'string'
        ? { backgroundColor: input.node.content[column].attrs['backgroundColor'] }
        : {}),
    });
  }
  return { lines, boxes, height };
}

/** A cell stacks its child blocks with padding; child dispatch selects their own layout policy. */
export function layoutDocTableCell(input: DocBlockLayoutInput): DocBlockContentLayout {
  const padding = Math.min(8, input.width / 4);
  const lines: LayoutLine[] = [];
  const boxes: RichTextBlockBox[] = [];
  let top = padding;
  input.node.content.forEach((child, index) => {
    const layout = input.layoutChild(child, index, Math.max(1, input.width - padding * 2));
    for (const line of layout.lines) lines.push({ ...line, x: line.x + padding, y: line.y + top });
    for (const box of layout.boxes ?? []) boxes.push({ ...box, x: box.x + padding, y: box.y + top });
    top += layout.height;
    if (index < input.node.content.length - 1)
      top += parseRichTextParagraphSpacing(child.attrs['spacingAfter']) ?? input.paragraphDefaults.spacingAfter;
  });
  const height = top + padding;
  const preferredHeight = input.preferredHeight;
  // An explicitly sized cell may reduce its vertical padding to fit content that otherwise fits the row.
  if (preferredHeight !== undefined && preferredHeight < height && preferredHeight >= height - padding * 2) {
    const insetReduction = (height - preferredHeight) / 2;
    return {
      lines: lines.map((line) => ({ ...line, y: line.y - insetReduction })),
      boxes: boxes.map((box) => ({ ...box, y: box.y - insetReduction })),
      height: preferredHeight,
    };
  }
  return { lines, boxes, height };
}
