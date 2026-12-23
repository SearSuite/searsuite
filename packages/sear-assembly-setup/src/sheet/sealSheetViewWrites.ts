import { ViewExtensionBase, ViewExtensionRole, sealViewExtensionLifecycle, type ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';
import { type CellProperties } from '@searsuite/sear-render-registry';

/** Pins presentation contracts independently of business state ownership. */
export function sealSheetViewWrites<Context>(
  views: ViewExtensionRegistry<Context, CellProperties>,
  assertWrite: () => void,
): void {
  views.forEach((view) => {
    if (view instanceof ViewExtensionBase)
      ViewExtensionBase.prototype.enforceRuntimeWriteBoundary.call(view, assertWrite);
    else sealViewExtensionLifecycle(view, assertWrite);
    for (const name of ['key', 'depth', 'warnOnDuplicateDepth', ViewExtensionRole]) {
      Object.defineProperty(view, name, { value: Reflect.get(view, name), writable: false, configurable: false });
    }
    for (const name of [
      'render',
      'dirtyRect',
      'onClick',
      'onDblClick',
      'onMouseDown',
      'onMouseMove',
      'onMouseUp',
      'onMouseEnter',
      'onMouseLeave',
      'onPointerRefresh',
    ]) {
      Object.defineProperty(view, name, { value: Reflect.get(view, name), writable: false, configurable: false });
    }
  });
}
