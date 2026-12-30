import { PresentationCommandBus } from '@searsuite/sear-assembly-commands';
import { type EditorLifecycleStack, installPresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { type Container, Scope } from '@searsuite/sear-foundation-di';
import { I18nPlugin, OverlayPlugin, ThemePlugin } from '@searsuite/sear-render';
import { CursorEngine, CursorPlugin, DragPlugin, HeadlessCursorEngine, PointerPlugin } from '@searsuite/sear-render-cursor';
import {
  ClipboardPlugin, FocusPlugin, HeadlessKeyboardRouter, HeadlessPointerCapture, HeadlessTextInput, KeyboardRouter,
  PointerCapture, ShortcutPlugin, TextInput,
} from '@searsuite/sear-render-input';
import { HeadlessScroller, Scroller, ScrollGestureAdapter, ScrollManager, ScrollPlugin } from '@searsuite/sear-render-scroll';

/** Host bindings shared by standalone presentations. A child can supply scoped adapters. */
export interface PresentationAdapters {
  /** Host event sources and other environment values are registered before adapters resolve. */
  registerEnvironment?(container: Container): void;
  readonly scrollGestures?: new (...args: never[]) => ScrollGestureAdapter;
  readonly cursorEngine?: new (...args: never[]) => CursorEngine;
  readonly keyboardRouter?: new (...args: never[]) => KeyboardRouter;
  readonly pointerCapture?: new (...args: never[]) => PointerCapture;
  readonly textInput?: new (...args: never[]) => TextInput;
}

/** Interactive text editors require host implementations of the three input adapters. */
export interface TextPresentationAdapters extends PresentationAdapters {
  readonly keyboardRouter: new (...args: never[]) => KeyboardRouter;
  readonly pointerCapture: new (...args: never[]) => PointerCapture;
  readonly textInput: new (...args: never[]) => TextInput;
}

interface Surface {
  readonly adapters: PresentationAdapters;
  readonly renderOnly?: boolean | undefined;
  readonly embedded?: { readonly cursor: CursorEngine; readonly capture: PointerCapture };
}

/** Install before any feature resolves its dependencies. Each mount owns exactly one of each service. */
export function registerPresentationInfrastructure(
  container: Container,
  lifecycle: EditorLifecycleStack,
  target: unknown,
  surface: Surface,
): (assertWrite: () => void) => void {
  const { embedded } = surface;
  const adapters = surface.renderOnly || embedded ? {} : surface.adapters;
  container.register(PresentationCommandBus.symbol, PresentationCommandBus, Scope.Singleton);
  container.register(TextInput.symbol, adapters.textInput ?? HeadlessTextInput, Scope.Singleton);
  container.register(KeyboardRouter.symbol, adapters.keyboardRouter ?? HeadlessKeyboardRouter, Scope.Singleton);
  if (adapters.scrollGestures) container.register(ScrollGestureAdapter.symbol, adapters.scrollGestures, Scope.Singleton);
  if (embedded) {
    container.registerInstance(CursorEngine.symbol, embedded.cursor);
    container.registerInstance(PointerCapture.symbol, embedded.capture);
  } else {
    container.register(CursorEngine.symbol, adapters.cursorEngine ?? HeadlessCursorEngine, Scope.Singleton);
    container.register(PointerCapture.symbol, adapters.pointerCapture ?? HeadlessPointerCapture, Scope.Singleton);
  }

  const services = [
    installPresentationPlugin(container, PointerPlugin, undefined, lifecycle),
    installPresentationPlugin(container, CursorPlugin, { target }, lifecycle),
    installPresentationPlugin(container, FocusPlugin, undefined, lifecycle),
    installPresentationPlugin(container, ShortcutPlugin, undefined, lifecycle),
    installPresentationPlugin(container, ClipboardPlugin, undefined, lifecycle),
    installPresentationPlugin(container, ScrollPlugin, { target: embedded || surface.renderOnly ? undefined : target }, lifecycle),
    installPresentationPlugin(container, DragPlugin, undefined, lifecycle),
    installPresentationPlugin(container, ThemePlugin, undefined, lifecycle),
    installPresentationPlugin(container, I18nPlugin, undefined, lifecycle),
    installPresentationPlugin(container, OverlayPlugin, undefined, lifecycle),
  ];
  const commands = container.resolve<PresentationCommandBus>(PresentationCommandBus.symbol);
  return (assertWrite) => {
    commands.enforceRegistrationBoundary(assertWrite);
    for (const plugin of services) {
      if ('enforceRegistrationBoundary' in plugin) plugin.enforceRegistrationBoundary(assertWrite);
    }
  };
}

/** Bind one scroll publisher to a logical viewport. Offscreen surfaces have no native listener. */
export function registerViewportScroll(
  container: Container,
  viewport: { readonly width: number; readonly height: number },
  adapter: (new (...args: never[]) => Scroller) | undefined,
  renderOnly?: boolean,
): { readonly scroller: Scroller; readonly scrollManager: ScrollManager } {
  container.register(Scroller.symbol, renderOnly || !adapter ? HeadlessScroller : adapter, Scope.Singleton);
  const scroller = container.resolve<Scroller>(Scroller.symbol);
  // A Workbook can outlive several host resizes. The first resize notification arrives after session restore.
  const size = scroller.readViewportSize?.() ?? viewport;
  const scrollManager = new ScrollManager(size.width, size.height);
  container.registerInstance(ScrollManager.symbol, scrollManager);
  if (!renderOnly && adapter) scrollManager.addPublisher(scroller.getPublisher());
  return { scroller, scrollManager };
}
