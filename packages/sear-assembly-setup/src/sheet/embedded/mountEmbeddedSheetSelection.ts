import { type SheetCommandBus, type SheetQueryRegistry } from '@searsuite/sear-assembly-commands';
import { GetActiveCell, GetSelection, SelectRangeCommand, SheetSelectionSource } from '@searsuite/sear-plugin-selection';
import { type Point } from '@searsuite/sear-foundation-rect';
import { type CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import {
  getSheetRangePositionRect,
  getSheetSelectionShadeRects,
  sheetSelectionColors,
  type SheetRangePositionContext,
} from '@searsuite/sear-render';
import { type CoordinatePoint, type RenderContext } from '@searsuite/sear-render-context';

/** Adapts Sheet-local pointer coordinates to selection commands and paints the committed range. */
export function mountEmbeddedSheetSelection(
  geometry: SheetRangePositionContext,
  merges: CellMergeMatrix,
  commands: SheetCommandBus,
  queries: SheetQueryRegistry,
) {
  const { rowSizes, columnSizes, offsetX, offsetY } = geometry;
  const lastRow = rowSizes.shape[1] - 1;
  const lastColumn = columnSizes.shape[1] - 1;
  let anchor: Point | undefined;
  let focus: Point | undefined;
  let selectingRows = false;
  let selectingColumns = false;

  function getCell({ x, y }: CoordinatePoint): Point {
    const row = Math.max(0, Math.min(y - offsetY, rowSizes.getDimensionRightBoundaryByIndex(lastRow)));
    const column = Math.max(0, Math.min(x - offsetX, columnSizes.getDimensionRightBoundaryByIndex(lastColumn)));
    return [rowSizes.getRightBoundaryColIndexByDimension(row), columnSizes.getRightBoundaryColIndexByDimension(column)];
  }

  function updateSelection(start: Point, end: Point): void {
    commands.run(SelectRangeCommand, {
      anchor: [selectingColumns ? 0 : start[0], selectingRows ? 0 : start[1]],
      focus: [selectingColumns ? lastRow : end[0], selectingRows ? lastColumn : end[1]],
      source: SheetSelectionSource.Pointer,
    });
  }

  return {
    readActiveCell(): Readonly<Point> | undefined {
      return !anchor || selectingRows || selectingColumns ? undefined : queries.run(GetActiveCell, undefined) ?? undefined;
    },
    start(point: CoordinatePoint): boolean {
      if (lastRow < 0 || lastColumn < 0) return false;
      selectingRows = point.x < offsetX;
      selectingColumns = point.y < offsetY;
      anchor = focus = getCell(point);
      updateSelection(anchor, focus);
      return true;
    },
    extend(point: CoordinatePoint): boolean {
      if (!anchor || !focus) return false;
      const next = getCell(point);
      if ((selectingColumns || next[0] === focus[0]) && (selectingRows || next[1] === focus[1])) return false;
      updateSelection(anchor, next);
      focus = next;
      return true;
    },
    paint(context: RenderContext): void {
      if (!anchor) return;
      const range = queries.run(GetSelection, undefined);
      if (!range) return;
      const rect = getSheetRangePositionRect(range.start, range.end, geometry);
      if (!rect || rect.width < 2 || rect.height < 2) return;
      const cell = queries.run(GetActiveCell, undefined);
      const merge = cell && merges.findRange(...cell);
      const active =
        cell && getSheetRangePositionRect(merge?.getPoint(0) ?? cell, merge?.getPoint(1) ?? cell, geometry);
      context.setFillStyle(sheetSelectionColors.defaultBackgroundColor);
      for (const shade of getSheetSelectionShadeRects(rect, active)) {
        context.beginPath();
        context.rect(shade.x, shade.y, shade.width, shade.height);
        context.fill();
      }
      context.setStrokeStyle(sheetSelectionColors.defaultBorderColor);
      context.setLineWidth(2);
      context.strokeRect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2);
    },
  };
}
