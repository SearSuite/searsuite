import type { BaseViewImplementation } from './BaseView';
import type { ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import type { PresentationPluginOptions } from '@searsuite/sear-assembly-plugin';
import type { QueryRegistry } from '@searsuite/sear-assembly-commands';
import type { Platform } from '@searsuite/sear-foundation-platform';
import type { RenderContext, RenderViewportSize } from '@searsuite/sear-render-context';
import type { PresentationAdapters } from '../PresentationInfrastructure';
import type { BaseBookConnection } from './BaseBookConnection';
import type { BaseBookNavigationView } from './runtimePlugin/navigation/BaseBookNavigationView';
import type { BaseBookViewCommandBus } from './BaseBookViewCommandBus';

/** Presentation options accept only a borrowed connection and view-local dependencies. */
export interface BaseBookEditorConfiguration extends PresentationPluginOptions, BaseBookConnection {
  /** Supplies the platform and the rendering context for this mount. */
  readonly adapters: PresentationAdapters & {
    readonly platform: new (...args: never[]) => Platform;
    createRenderContext(platform: Platform): RenderContext;
  };
  /** Initial logical bounds and raster scale of the drawing surface. */
  readonly viewport: RenderViewportSize;
  /** Requested pane width in logical units. Defaults to 240. */
  readonly navigationWidth?: number;
  /** Skips input registration while keeping observation-driven painting active. */
  readonly renderOnly?: boolean;
  /** Additional independently injected view layers, ordered by depth. */
  readonly viewExtensions?: readonly BaseViewImplementation[];
  /** Selects the injectable navigation renderer for this mount. */
  readonly views: {
    readonly navigation: new (...args: never[]) => BaseBookNavigationView;
  };
}

/** View-local controls. Destroying a mount leaves its source BaseBook running. */
export interface BaseBookEditor {
  /** Dispatches local input, resize and repaint requests. */
  readonly commands: Pick<BaseBookViewCommandBus, 'run'>;
  /** Reads presentation state such as the current scroll offset. */
  readonly queries: Pick<QueryRegistry, 'run'>;
  /** Observes committed presentation state independently of the book. */
  readonly observations: Pick<ObservationRegistry, 'subscribe' | 'getSnapshot'>;
  /** Removes listeners and subscriptions while leaving the shared book usable. */
  destroy(): void;
}
