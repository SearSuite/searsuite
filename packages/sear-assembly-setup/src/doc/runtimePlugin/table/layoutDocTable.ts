import { type CSRMatrixData } from '@searsuite/sear-foundation-common';
import { CSRMatrix } from '@searsuite/sear-domain-matrix';
import { resolveDocVerticalInset } from '@searsuite/sear-domain-editor';
import { BorderLinePaint, CellBorderMatrix, type SheetCellBorder } from '@searsuite/sear-plugin-cell-border';
import { type SheetCellFill } from '@searsuite/sear-plugin-cell-fill';
import { projectGridBorderLines } from '@searsuite/sear-render';
import {
  DocTableAttribute,
  DocTableCellAttribute,
  DocTableCellFormatAttribute,
  findDocTableGridCell,
  resolveDocTableGrid,
  type DocTableGrid,
  type DocTableGridCell,
  type ReadonlyDocNodeSchema,
  type DocTableColumnRange,
  parseRichTextParagraphSpacing,
  type LayoutLine,
  type RichTextBlockBox,
  type TableAttrs,
} from '@searsuite/sear-domain-doc';
import { createTableAxisDimensions, SheetVerticalAlignment } from '@searsuite/sear-assembly-doc';
import { type DocBlockContentLayout, type DocBlockLayoutInput } from '../../DocBlockLayoutRegistry';
import { horizontalScrollbarHeight } from '@searsuite/sear-render-node';
import { defaultSheetConfig } from '@searsuite/sear-assembly-config';

/** Reserved native table chrome height, outside the rich-text cells. */
export const nativeDocTableHeaderHeight = defaultSheetConfig.sheetOffsetY;
/** Minimum row height when the native table has no explicit row size. */
export const nativeDocTableDefaultRowHeight = 32;
/** Native rich-text cells start at the top unless the document specifies an alignment. */
export const nativeDocTableDefaultVerticalAlignment = SheetVerticalAlignment.Top;
/** Default text inset used by native table cells. */
export const nativeDocTableCellPadding = 8;
/** Default border color of native table cells. */
const nativeDocTableBorderColor = '#d3d5da';

/** The native table's logical axes measured by its own rich-text layout. */
export interface NativeDocTableGeometry extends Readonly<Record<string, unknown>> {
  readonly grid: DocTableGrid;
  readonly rowBoundaries: readonly number[];
  readonly columnBoundaries: readonly number[];
  readonly contentTop: number;
  readonly contentWidth: number;
  readonly contentHeight: number;
}

/** Reads the same sparse or local background for layout and rich clipboard projections. */
export function createDocTableBackgroundReader(table: ReadonlyDocNodeSchema, grid: DocTableGrid) {
  const data = table.attrs?.[DocTableCellFormatAttribute.Fill] as CSRMatrixData<SheetCellFill> | undefined;
  const fills = data && new CSRMatrix(data, [grid.rows.length, grid.columns]);
  return ({ row, start, childIndex }: DocTableGridCell): string | undefined => {
    const color = fills?.getItem(row, start)
      ?? table.content?.[row]?.content?.[childIndex]?.attrs?.[DocTableCellAttribute.BackgroundColor];
    return typeof color === 'string' ? color : undefined;
  };
}

/** Measures native table anchors using shared geometry for ordinary and merged cells. */
export function layoutDocTable(input: DocBlockLayoutInput): DocBlockContentLayout {
  const grid = resolveDocTableGrid(input.node);
  const { rows: placements, columns: logicalColumns, hasSpans } = grid;
  const attrs = input.node.attrs as TableAttrs;
  const rowData = attrs[DocTableAttribute.RowHeights];
  const columnData = attrs[DocTableAttribute.ColumnWidths];
  const columns = columnData ? logicalColumns : Math.max(1, logicalColumns);
  const defaultRowHeight = nativeDocTableDefaultRowHeight;
  const rowSizes = rowData && createTableAxisDimensions(rowData, placements.length, defaultRowHeight);
  const shape: [number, number] = [placements.length, logicalColumns];
  const readBackground = createDocTableBackgroundReader(input.node, grid);
  const alignmentData = attrs[DocTableCellFormatAttribute.VerticalAlignment] as CSRMatrixData<SheetVerticalAlignment> | undefined;
  const alignments = alignmentData && new CSRMatrix(alignmentData, shape);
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
  const contentTop = input.path.length === 1 ? nativeDocTableHeaderHeight : 0;
  const rowTops = new Array<number>(placements.length + 1).fill(contentTop);
  const measuredRows = placements.map(({ cells }, rowIndex) => {
    const top = rowTops[rowIndex];
    const measured = cells.map((cell) => {
      const path = [rowIndex, cell.childIndex];
      const preferredHeight = rowSizes
        ? rowSizes.getDimensionRightBoundaryByIndex(cell.endRow - 1) - rowSizes.getDimensionLeftBoundaryByIndex(rowIndex)
        : undefined;
      const layout = input.layoutChild(
        input.node.content[rowIndex].content[cell.childIndex],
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

  const cellBox = (range: DocTableColumnRange, row: number, endRow: number): RichTextBlockBox => ({
    x: columnBoundary(range.start),
    y: rowTops[row],
    width: columnBoundary(range.end) - columnBoundary(range.start),
    height: rowTops[endRow] - rowTops[row],
    borderColor: nativeDocTableBorderColor,
    borderWidth: 1,
    borderWidthInViewUnits: true,
    // Right and bottom borders cover shared edges, including where other cells meet a spanning cell.
    borderEdges: { left: range.start === 0, top: row === 0 },
  });

  measuredRows.forEach((measured, rowIndex) => {
    for (const { cell, path, layout } of measured) {
      const box = cellBox(cell, rowIndex, cell.endRow);
      const backgroundColor = readBackground(cell);
      const alignment = alignments?.getItem(rowIndex, cell.start) ?? nativeDocTableDefaultVerticalAlignment;
      const contentY = box.y + resolveDocVerticalInset(box.height - layout.height, alignment);
      boxes.push({
        ...box,
        contentPath: [...input.path, ...path],
        ...(typeof backgroundColor === 'string' && backgroundColor ? { backgroundColor } : {}),
      });
      for (const line of layout.lines) lines.push({ ...line, x: box.x + line.x, y: contentY + line.y });
      for (const child of layout.boxes ?? []) boxes.push({ ...child, x: box.x + child.x, y: contentY + child.y });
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

  const borderData = attrs[DocTableCellFormatAttribute.Border] as CSRMatrixData<SheetCellBorder> | undefined;
  if (borderData?.data.length) {
    const borders = new CellBorderMatrix(borderData, shape);
    const strokes = projectGridBorderLines(borders,
      { startRow: 0, startCol: 0, endRow: shape[0] - 1, endCol: shape[1] - 1 },
      (row, column) => ({
        x: columnBoundary(column), y: rowTops[row],
        width: columnBoundary(column + 1) - columnBoundary(column), height: rowTops[row + 1] - rowTops[row],
      }),
      (row, column) => {
        const cell = hasSpans && findDocTableGridCell(grid, row, column);
        return cell ? [[cell.row, cell.start], [cell.endRow - 1, cell.end - 1]] : undefined;
      });
    for (const { line, stroke } of strokes) {
      boxes.push({
        x: line.x1, y: line.y1, width: line.x2 - line.x1, height: line.y2 - line.y1,
        borderStroke: { color: stroke.color, ...BorderLinePaint[stroke.style] },
      });
    }
  }

  const contentHeight = placements.length ? rowTops[placements.length] : contentTop + defaultRowHeight;
  return {
    lines,
    boxes,
    height: contentHeight + (scrollable ? horizontalScrollbarHeight : 0),
    ...(input.path.length === 1 ? { viewGeometry: Object.freeze({ grid, rowBoundaries: Object.freeze(rowTops.map((top) => top - contentTop)), columnBoundaries: Object.freeze(Array.from({ length: columns + 1 }, (_, column) => columnBoundary(column))), contentTop, contentWidth: layoutWidth, contentHeight: contentHeight - contentTop }) satisfies NativeDocTableGeometry } : {}),
    ...(columnSizes ? { width: tableWidth } : {}),
    ...(scrollable ? { horizontalViewport: { width: tableWidth, contentWidth: intrinsicWidth, contentHeight, offsetX: 0 } } : {}),
  };
}

/** A row gives its cells equal widths and adopts the tallest cell's height. */
export function layoutDocTableRow(input: DocBlockLayoutInput): DocBlockContentLayout {
  const columns = input.columns ?? Math.max(1, input.node.content.length);
  const columnWidth = Math.max(1, input.width) / columns;
  const cells = input.node.content.map((cell, index) => input.layoutChild(cell, index, columnWidth));
  const height = cells.reduce((max, cell) => Math.max(max, cell.height), nativeDocTableDefaultRowHeight);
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
      borderColor: nativeDocTableBorderColor,
      borderWidth: 1,
      borderWidthInViewUnits: true,
      // The preceding cell/row owns each internal edge.
      borderEdges: { left: column === 0, top: input.path.at(-1) === 0 },
      ...(input.node.content[column]?.attrs[DocTableCellAttribute.BackgroundColor] &&
      typeof input.node.content[column].attrs[DocTableCellAttribute.BackgroundColor] === 'string'
        ? { backgroundColor: input.node.content[column].attrs[DocTableCellAttribute.BackgroundColor] }
        : {}),
    });
  }
  return { lines, boxes, height };
}

/** A cell stacks its child blocks with padding; child dispatch selects their own layout policy. */
export function layoutDocTableCell(input: DocBlockLayoutInput): DocBlockContentLayout {
  const padding = Math.min(nativeDocTableCellPadding, input.width / 4);
  const lines: LayoutLine[] = [];
  const boxes: RichTextBlockBox[] = [];
  let top = padding;
  input.node.content.forEach((child, index) => {
    const layout = input.layoutChild(child, index, Math.max(1, input.width - padding * 2));
    for (const line of layout.lines) lines.push({ ...line, x: line.x + padding, y: line.y + top });
    for (const box of layout.boxes ?? []) boxes.push({ ...box, x: box.x + padding, y: box.y + top });
    top += layout.height;
    if (index < input.node.content.length - 1)
      top += parseRichTextParagraphSpacing(child.attrs['spacingAfter']) ??
        input.blockPresentation?.(child)?.after ?? input.paragraphDefaults.spacingAfter;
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
