import { SheetBorderSide, type CellBorderMatrix, type SheetBorderStroke } from '@searsuite/sear-plugin-cell-border';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type BorderLineSegment } from '@searsuite/sear-render-node';
import { type ViewportRange } from '../../ViewportRange';

/** Projects explicit sparse edges. Both renderers share merge clipping and adjacent-edge precedence. */
export function projectGridBorderLines(
  matrix: CellBorderMatrix,
  range: Pick<ViewportRange, 'startRow' | 'startCol' | 'endRow' | 'endCol'>,
  readRect: (row: number, column: number) => PositionRectProps | null,
  readMerge: (row: number, column: number) => readonly [readonly [number, number], readonly [number, number]] | undefined,
) {
  if (!matrix.shape[0] || !matrix.shape[1]) return [];
  const lines = new Map<string, { line: BorderLineSegment; stroke: SheetBorderStroke; priority: number }>();
  matrix.forEachStoredInRange(range.startRow, range.startCol, range.endRow, range.endCol, (border, row, column) => {
    if (!border) return;
    const rect = readRect(row, column);
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const [start, end] = readMerge(row, column) ?? [];
    for (const side of Object.values(SheetBorderSide)) {
      const stroke = border[side];
      if (!stroke) continue;
      if (
        start &&
        end &&
        ((side === SheetBorderSide.Top && row !== start[0]) ||
          (side === SheetBorderSide.Bottom && row !== end[0]) ||
          (side === SheetBorderSide.Left && column !== start[1]) ||
          (side === SheetBorderSide.Right && column !== end[1]))
      )
        continue;
      const horizontal = side === SheetBorderSide.Top || side === SheetBorderSide.Bottom;
      const boundary = horizontal
        ? row + (side === SheetBorderSide.Bottom ? 1 : 0)
        : column + (side === SheetBorderSide.Right ? 1 : 0);
      const key = horizontal ? `h:${boundary}:${column}` : `v:${row}:${boundary}`;
      const priority = side === SheetBorderSide.Top || side === SheetBorderSide.Left ? 1 : 0;
      const previous = lines.get(key);
      // Concurrent edits on opposite sides resolve identically on every client.
      if (previous && previous.priority > priority) continue;
      const x = rect.x + (side === SheetBorderSide.Right ? rect.width : 0);
      const y = rect.y + (side === SheetBorderSide.Bottom ? rect.height : 0);
      lines.set(key, {
        priority,
        stroke,
        line: { x1: x, y1: y, x2: horizontal ? x + rect.width : x, y2: horizontal ? y : y + rect.height },
      });
    }
  });
  return Array.from(lines, ([key, { line, stroke }]) => ({ key, line, stroke }));
}
