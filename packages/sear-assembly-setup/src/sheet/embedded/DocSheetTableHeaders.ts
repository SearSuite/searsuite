import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { computeViewportRange, type SheetRangePositionContext } from '@searsuite/sear-render';
import { type RenderContext } from '@searsuite/sear-render-context';
import { type ScrollManager } from '@searsuite/sear-render-scroll';

/** Table-local space reserved for the Doc selection bars. */
export const docSheetTableHeaderOffset = Object.freeze({ x: 10, y: 10 });

/** Draws unlabeled segments aligned to each visible row and column in the Doc table. */
export function paintDocSheetTableHeaders(
  context: RenderContext,
  geometry: SheetRangePositionContext,
  visible: PositionRectProps,
  scrollManager: ScrollManager,
): void {
  const { rowSizes, columnSizes, offsetX, offsetY } = geometry;
  const showLeft = visible.x < offsetX;
  const showTop = visible.y < offsetY;
  if (!showLeft && !showTop) return;
  const { startCol, endCol, startRow, endRow } = computeViewportRange(scrollManager, rowSizes, columnSizes, {
    x: offsetX,
    y: offsetY,
  });

  context.save();
  try {
    context.setFillStyle('#f0f2f5');
    context.setLineWidth(1);
    context.setStrokeStyle('#d7dce4');
    if (showLeft && showTop) paintHeaderSegment(context, 0, 0, offsetX, offsetY);
    if (showTop && visible.x + visible.width > offsetX) {
      for (let column = startCol; column <= endCol; column++) {
        const x = offsetX + columnSizes.getDimensionLeftBoundaryByIndex(column);
        paintHeaderSegment(context, x, 0, columnSizes.getItem(0, column) ?? 0, offsetY, 'left');
      }
    }
    if (showLeft && visible.y + visible.height > offsetY) {
      for (let row = startRow; row <= endRow; row++) {
        const y = offsetY + rowSizes.getDimensionLeftBoundaryByIndex(row);
        paintHeaderSegment(context, 0, y, offsetX, rowSizes.getItem(0, row) ?? 0, 'top');
      }
    }
  } finally {
    context.restore();
  }
}

function paintHeaderSegment(
  context: RenderContext,
  x: number,
  y: number,
  width: number,
  height: number,
  separator?: 'left' | 'top',
): void {
  if (width <= 0 || height <= 0) return;
  context.beginPath();
  context.rect(x, y, width, height);
  context.fill();

  if (!separator) return;
  // The embedded grid centers its stroke on the same cell boundary.
  context.beginPath();
  context.moveTo(x, y);
  context.lineTo(x + (separator === 'top' ? width : 0), y + (separator === 'left' ? height : 0));
  context.stroke();
}
