import { type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { type SheetQueryRegistry } from '@searsuite/sear-assembly-commands';
import { GetActiveCell, GetSelections } from '@searsuite/sear-plugin-selection';
import { type SheetSelectionView } from '@searsuite/sear-render';
import { PositionRect } from '@searsuite/sear-foundation-rect';
import { type CoordinatePoint, type RenderContext } from '@searsuite/sear-render-context';

/** Paints the host-owned selection through the shared Sheet selection view. */
export function mountEmbeddedSheetSelection(
  view: SheetSelectionView, runtime: SheetPresentationContext, queries: SheetQueryRegistry, offset: CoordinatePoint,
) {
  return {
    readActiveCell() { return queries.run(GetActiveCell, undefined) ?? undefined; },
    hasSelection() { return queries.run(GetSelections, undefined).length > 0; },
    paint(context: RenderContext): void {
      context.save();
      try {
        context.translate(-runtime.renderEngine.scrollManager.getState().x, 0);
        for (const node of view.render(runtime, offset)) {
          const clip = node.properties.overlayClipRect;
          node.drawScene(context, clip && new PositionRect(clip.x, clip.y, clip.width, clip.height));
        }
      } finally { context.restore(); }
    },
  };
}
