import { type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { type SheetQueryRegistry } from '@searsuite/sear-assembly-commands';
import { GetActiveCell, GetSelection } from '@searsuite/sear-plugin-selection';
import { type SheetSelectionView } from '@searsuite/sear-render';
import { PositionRect } from '@searsuite/sear-foundation-rect';
import { CellRegion, type CellProperties } from '@searsuite/sear-render-registry';
import { type CoordinatePoint, type RenderContext } from '@searsuite/sear-render-context';
import { type EventWithOffsetAndTarget } from '@searsuite/sear-render-event-engine';

/** Connects the shared Sheet selection view to the table host's gesture and paint coordinates. */
export function mountEmbeddedSheetSelection(
  view: SheetSelectionView,
  runtime: SheetPresentationContext,
  queries: SheetQueryRegistry,
  eventAt: (point: CoordinatePoint, clamp: boolean) => EventWithOffsetAndTarget<CellProperties>,
  offset: CoordinatePoint,
) {
  let activeCell = false;
  let selected = false;
  return {
    readActiveCell() {
      return selected && activeCell ? queries.run(GetActiveCell, undefined) ?? undefined : undefined;
    },
    start(point: CoordinatePoint): boolean {
      const event = eventAt(point, false);
      if (!event.target) return false;
      view.onMouseDown(runtime, event);
      selected = true;
      activeCell = event.target.properties.region === CellRegion.Grid;
      return true;
    },
    extend(point: CoordinatePoint): boolean {
      if (!selected) return false;
      const before = queries.run(GetSelection, undefined);
      view.onMouseMove(runtime, eventAt(point, true));
      const after = queries.run(GetSelection, undefined);
      return (
        before?.start[0] !== after?.start[0] ||
        before?.start[1] !== after?.start[1] ||
        before?.end[0] !== after?.end[0] ||
        before?.end[1] !== after?.end[1]
      );
    },
    end(point: CoordinatePoint): void {
      view.onMouseUp(runtime, eventAt(point, true));
    },
    paint(context: RenderContext): void {
      if (!selected) return;
      context.save();
      try {
        context.translate(-runtime.renderEngine.scrollManager.getState().x, 0);
        for (const node of view.render(runtime, offset)) {
          const clip = node.properties.overlayClipRect;
          node.drawScene(context, clip && new PositionRect(clip.x, clip.y, clip.width, clip.height));
        }
      } finally {
        context.restore();
      }
    },
  };
}
