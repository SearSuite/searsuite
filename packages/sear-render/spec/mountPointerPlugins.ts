import { PresentationCommandBus } from '@searsuite/sear-assembly-commands';
import { installPresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { Container, Scope } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { CursorEngine, CursorPlugin, DragPlugin, HeadlessCursorEngine, PointerPlugin } from '@searsuite/sear-render-cursor';
import { PointerCapture } from '@searsuite/sear-render-input';
import { type SheetPointerPosition } from '../src/sheet/grid/SheetGridPointerView';

/** Mount real presentation services even when a Sheet feature is tested in isolation. */
export function mountPointerPlugins(options: { engine?: CursorEngine; capture?: PointerCapture; platform?: Platform } = {}) {
  const container = new Container();
  container.registerInstance(Platform.symbol, options.platform ?? { warn: jest.fn() });
  container.register(PresentationCommandBus.symbol, PresentationCommandBus, Scope.Singleton);
  container.registerInstance(CursorEngine.symbol, options.engine ?? new HeadlessCursorEngine());
  if (options.capture) container.registerInstance(PointerCapture.symbol, options.capture);
  const pointer = installPresentationPlugin(container, PointerPlugin<SheetPointerPosition>, undefined);
  const cursor = installPresentationPlugin(container, CursorPlugin<SheetPointerPosition>, { target: {} });
  const drag = installPresentationPlugin(container, DragPlugin, undefined);
  return { pointer, cursor, drag, container };
}
