import { type ConfigEngine } from '@searsuite/sear-assembly-config';
import { type DataEngine } from '@searsuite/sear-domain-state';
import { type SheetRenderCoordinatorManager } from '@searsuite/sear-render-registry';
import { type ScrollManager } from '@searsuite/sear-render-scroll';

/** Services shared by the standalone and embedded Sheet grid renderers. */
export interface SheetGridRenderContext {
  readonly configEngine: ConfigEngine;
  readonly dataEngine: DataEngine;
  getDataEngine(): DataEngine;
  readonly renderEngine: {
    readonly scrollManager: ScrollManager;
    readonly renderCoordinatorManager: SheetRenderCoordinatorManager;
  };
}
