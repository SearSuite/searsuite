import { type RenderLayer } from '@searsuite/sear-render-node';
import { type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { type SheetQueryRegistry } from '@searsuite/sear-assembly-commands';
import { GetActiveCell, GetSelections } from '@searsuite/sear-plugin-selection';
import { type SheetSelectionView } from '@searsuite/sear-render';
import { type CoordinatePoint } from '@searsuite/sear-render-context';

/** Projects the host-owned selection through the shared Sheet selection view. */
export function mountEmbeddedSheetSelection(
  view: SheetSelectionView, runtime: SheetPresentationContext, queries: SheetQueryRegistry, offset: CoordinatePoint,
) {
  return {
    readActiveCell() { return queries.run(GetActiveCell, undefined) ?? undefined; },
    hasSelection() { return queries.run(GetSelections, undefined).length > 0; },
    render(): RenderLayer[] {
      return [{
        offset: { x: -runtime.renderEngine.scrollManager.getState().x, y: 0 },
        nodes: view.render(runtime, offset),
      }];
    },
  };
}
