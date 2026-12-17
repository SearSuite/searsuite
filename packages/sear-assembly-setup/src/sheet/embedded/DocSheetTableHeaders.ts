import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { computeViewportRange, type SheetRangePositionContext } from '@searsuite/sear-render';
import { type RenderContext } from '@searsuite/sear-render-context';
import { FixBoxNode } from '@searsuite/sear-render-node';
import { CellRegion, CellRenderType, type CellProperties } from '@searsuite/sear-render-registry';
import { type ScrollManager } from '@searsuite/sear-render-scroll';

/** Table-local space reserved for the Doc selection bars. */
export const docSheetTableHeaderOffset = Object.freeze({ x: 10, y: 10 });

/** Compact header segment with the same scene geometry for painting and pointer hit testing. */
class DocSheetTableHeaderNode extends FixBoxNode<CellProperties> {
  public override drawScene(context: RenderContext): void {
    context.save();
    context.setFillStyle('#f0f2f5');
    context.setLineWidth(1);
    context.setStrokeStyle('#d7dce4');
    context.beginPath();
    context.rect(this.x, this.y, this.width, this.height);
    context.fill();
    const region = this.properties.region;
    if (region !== CellRegion.Corner) {
      context.beginPath();
      context.moveTo(this.x, this.y);
      context.lineTo(
        this.x + (region === CellRegion.RowHeader ? this.width : 0),
        this.y + (region === CellRegion.ColumnHeader ? this.height : 0),
      );
      context.stroke();
    }
    context.restore();
  }
}

/** Builds the visible row, column and corner header nodes in Sheet-local coordinates. */
export function createDocSheetTableHeaderNodes(
  geometry: SheetRangePositionContext,
  visible: PositionRectProps,
  scrollManager: ScrollManager,
): DocSheetTableHeaderNode[] {
  const { rowSizes, columnSizes, offsetX, offsetY } = geometry;
  const showLeft = visible.x < offsetX;
  const showTop = visible.y < offsetY;
  if (!showLeft && !showTop) return [];
  const { startCol, endCol, startRow, endRow } = computeViewportRange(scrollManager, rowSizes, columnSizes, {
    x: offsetX,
    y: offsetY,
  });
  const headers: DocSheetTableHeaderNode[] = [];
  if (showLeft && showTop) {
    headers.push(
      new DocSheetTableHeaderNode(
        { x: 0, y: 0, width: offsetX, height: offsetY },
        { type: CellRenderType.Affix, region: CellRegion.Corner, depth: 10 },
      ),
    );
  }
  if (showTop && visible.x + visible.width > offsetX) {
    for (let column = startCol; column <= endCol; column++) {
      const width = columnSizes.getItem(0, column) ?? 0;
      if (width <= 0) continue;
      headers.push(
        new DocSheetTableHeaderNode(
          { x: offsetX + columnSizes.getDimensionLeftBoundaryByIndex(column), y: 0, width, height: offsetY },
          {
            type: CellRenderType.Affix,
            region: CellRegion.ColumnHeader,
            startColIndex: column,
            endColIndex: column,
            depth: 10,
          },
        ),
      );
    }
  }
  if (showLeft && visible.y + visible.height > offsetY) {
    for (let row = startRow; row <= endRow; row++) {
      const height = rowSizes.getItem(0, row) ?? 0;
      if (height <= 0) continue;
      headers.push(
        new DocSheetTableHeaderNode(
          { x: 0, y: offsetY + rowSizes.getDimensionLeftBoundaryByIndex(row), width: offsetX, height },
          { type: CellRenderType.Affix, region: CellRegion.RowHeader, startRowIndex: row, endRowIndex: row, depth: 10 },
        ),
      );
    }
  }
  return headers;
}
