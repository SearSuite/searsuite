import { defineStateObservation } from '@searsuite/sear-foundation-subscription';
import { defineQuery } from '@searsuite/sear-assembly-commands';
import { defineCommand } from '@searsuite/sear-foundation-common';
import type { RenderViewportSize, CoordinatePoint } from '@searsuite/sear-render-context';

/** Logical surface dimensions and the current navigation window. */
export interface BaseBookViewport extends RenderViewportSize {
  /** Pane width after clamping to the available surface. */
  readonly navigationWidth: number;
  /** Logical scroll offset from the top of the navigation list. */
  readonly scrollTop: number;
}
/** Updates the logical bounds and raster scale of this mount. */
export const ResizeBaseViewportCommand = defineCommand<'baseBookView', RenderViewportSize, void>(
  'base.viewport.resize',
);
/** Applies a vertical delta and reports whether the offset changed. */
export const ScrollBaseNavigationCommand = defineCommand<'baseBookView', number, boolean>('base.navigation.scroll');
/** Repaints the current presentation from its latest projection. */
export const RenderBaseCommand = defineCommand<'baseBookView', void, void>('base.render');
/** Updates the highlighted row at a logical pointer position. */
export const HoverBaseNavigationCommand = defineCommand<'baseBookView', CoordinatePoint, void>('base.navigation.hover');
/** Track the origin of a native navigation gesture before the host synthesizes a click. */
export const PressBaseNavigationCommand = defineCommand<'baseBookView', CoordinatePoint | null, void>(
  'base.navigation.press',
);
/** Hit-tests the pane and dispatches the matching selection or expansion command. */
export const ClickBaseNavigationCommand = defineCommand<'baseBookView', CoordinatePoint, void>('base.navigation.click');
/** Reads the current dimensions, scale and scroll position of one mount. */
export const ReadBaseViewportQuery = defineQuery<void, BaseBookViewport>('base.viewport.read');
/** Publishes committed logical viewport changes of one presentation. */
export const BaseViewportObservation = defineStateObservation<BaseBookViewport>('base.viewport');
