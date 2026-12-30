import { ViewExtensionBase, ViewExtensionRole, sealViewExtensionLifecycle, type ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';
import { type NodeProperties } from '@searsuite/sear-render-node';
import { type ViewExtension } from '@searsuite/sear-render-event-engine';
import { sealContributionWrites } from '@searsuite/sear-assembly-plugin';

/** Pins presentation contracts independently of business state ownership. */
export function sealViewWrites<Context, Properties extends NodeProperties, View extends ViewExtension<Context, Properties>>(
  views: ViewExtensionRegistry<Context, Properties, View>,
  assertWrite: () => void,
): void {
  sealContributionWrites(views, assertWrite);
  views.forEach((view) => {
    if (view instanceof ViewExtensionBase)
      ViewExtensionBase.prototype.enforceRuntimeWriteBoundary.call(view, assertWrite);
    else sealViewExtensionLifecycle(view, assertWrite);
    for (const name of ['key', 'depth', 'warnOnDuplicateDepth', ViewExtensionRole]) {
      Object.defineProperty(view, name, { value: Reflect.get(view, name), writable: false, configurable: false });
    }
    for (const name of [
      'render',
      'renderLayer',
      'renderOverlay',
      'renderBackground',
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
