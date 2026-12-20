import { type ConfigEngine } from '@searsuite/sear-assembly-config';
import { type SheetDataEngine } from '@searsuite/sear-domain-sheet';
import { type RenderContext } from '@searsuite/sear-render-context';
import { type ViewExtension } from '@searsuite/sear-render-event-engine';
import { type SceneGraph } from '@searsuite/sear-render-node';
import { type CellProperties, type SheetRenderCoordinatorManager } from '@searsuite/sear-render-registry';
import { type ScrollManager } from '@searsuite/sear-render-scroll';

/** Presentation services available to both standalone and embedded Sheet views. */
export interface SheetPresentationContext {
  /** Whether this sheet's selection is active in its host. Standalone sheets are active by default. */
  readonly isSelectionActive?: boolean;
  readonly configEngine: ConfigEngine;
  readonly dataEngine: SheetDataEngine;
  getDataEngine(): SheetDataEngine;
  readonly renderEngine: {
    readonly renderContext: RenderContext;
    readonly scrollManager: ScrollManager;
    readonly renderCoordinatorManager: SheetRenderCoordinatorManager;
  };
  getStage(): SceneGraph<CellProperties>;
  /** Rebuilds the viewport after a view changes the body cell presentation. */
  refreshViewport(): void;
  requestRender(...views: Pick<ViewExtension<SheetPresentationContext, CellProperties>, 'key'>[]): void;
}
