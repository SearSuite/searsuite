import { registerHistoryActions } from '@searsuite/sear-render';
import { PresentationCommandBus, QueryRegistry } from '@searsuite/sear-assembly-commands';
import { type EditorLifecycleStack, installPresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { type Container, Scope } from '@searsuite/sear-foundation-di';
import { ActionPlugin, ReadPresentationActionsQuery, I18nPlugin, OverlayPlugin, ThemePlugin } from '@searsuite/sear-render';
import { CursorEngine, CursorPlugin, DragPlugin, HeadlessCursorEngine, PointerPlugin } from '@searsuite/sear-render-cursor';
import {
  ClipboardPlugin, FocusPlugin, HeadlessKeyboardRouter, HeadlessPointerCapture, HeadlessTextInput, KeyboardRouter,
  PointerCapture, ShortcutPlugin, TextInput,
} from '@searsuite/sear-render-input';
import { ViewportPlugin, RenderInvalidationPlugin, ZoomPlugin, HeadlessScroller, Scroller, ScrollGestureAdapter, ScrollManager, ScrollPlugin } from '@searsuite/sear-render-scroll';

/** Host bindings shared by standalone presentations. A child can supply scoped adapters. */
export interface PresentationAdapters {
  /** Host event sources and other environment values are registered before adapters resolve. */
  registerEnvironment?(container: Container): void;
  /** Optional adapter for recognizing native scroll and pinch gestures. */
  readonly scrollGestures?: new (...args: never[]) => ScrollGestureAdapter;
  /** Adapter that applies the winning cursor token to the host surface. */
  readonly cursorEngine?: new (...args: never[]) => CursorEngine;
  /** Keyboard event source shared by the presentation's shortcut handlers. */
  readonly keyboardRouter?: new (...args: never[]) => KeyboardRouter;
  /** Adapter that tracks captured pointers outside the mounted surface. */
  readonly pointerCapture?: new (...args: never[]) => PointerCapture;
  /** Host text, composition and clipboard event source. */
  readonly textInput?: new (...args: never[]) => TextInput;
}

/** Interactive text editors require host implementations of the three input adapters. */
export interface TextPresentationAdapters extends PresentationAdapters {
  /** Keyboard router required by interactive text views. */
  readonly keyboardRouter: new (...args: never[]) => KeyboardRouter;
  /** Host pointer capture implementation used by text selection drags. */
  readonly pointerCapture: new (...args: never[]) => PointerCapture;
  /** Adapter that connects interactive editing to host text and composition events. */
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
  const isolated = !!(surface.renderOnly || embedded);
  const adapters = isolated ? {} : surface.adapters;
  // Preview surfaces never attach the parent's native input listeners.
  const needsAdapter = (token: symbol) => isolated || !container.hasBinding(token);
  container.register(PresentationCommandBus.symbol, PresentationCommandBus, Scope.Singleton);
  if (needsAdapter(TextInput.symbol)) container.register(TextInput.symbol, adapters.textInput ?? HeadlessTextInput, Scope.Singleton);
  if (needsAdapter(KeyboardRouter.symbol)) container.register(KeyboardRouter.symbol, adapters.keyboardRouter ?? HeadlessKeyboardRouter, Scope.Singleton);
  if (needsAdapter(ScrollGestureAdapter.symbol)) {
    const gestures = adapters.scrollGestures;
    if (gestures) container.register(ScrollGestureAdapter.symbol, gestures, Scope.Singleton);
  }
  if (embedded) {
    container.registerInstance(CursorEngine.symbol, embedded.cursor);
    container.registerInstance(PointerCapture.symbol, embedded.capture);
  } else {
    if (needsAdapter(CursorEngine.symbol)) container.register(CursorEngine.symbol, adapters.cursorEngine ?? HeadlessCursorEngine, Scope.Singleton);
    if (needsAdapter(PointerCapture.symbol)) container.register(PointerCapture.symbol, adapters.pointerCapture ?? HeadlessPointerCapture, Scope.Singleton);
  }

  const root = embedded || surface.renderOnly ? undefined : target;
  const services = [
    installPresentationPlugin(container, ViewportPlugin, { target: root }, lifecycle),
    installPresentationPlugin(container, RenderInvalidationPlugin, undefined, lifecycle),
    installPresentationPlugin(container, ZoomPlugin, undefined, lifecycle),
    installPresentationPlugin(container, ActionPlugin, undefined, lifecycle),
    installPresentationPlugin(container, PointerPlugin, undefined, lifecycle),
    installPresentationPlugin(container, CursorPlugin, { target }, lifecycle),
    installPresentationPlugin(container, FocusPlugin, undefined, lifecycle),
    installPresentationPlugin(container, ShortcutPlugin, undefined, lifecycle),
    installPresentationPlugin(container, ClipboardPlugin, undefined, lifecycle),
    installPresentationPlugin(container, ScrollPlugin, { target: root }, lifecycle),
    installPresentationPlugin(container, DragPlugin, undefined, lifecycle),
    installPresentationPlugin(container, ThemePlugin, undefined, lifecycle),
    installPresentationPlugin(container, I18nPlugin, undefined, lifecycle),
    installPresentationPlugin(container, OverlayPlugin, undefined, lifecycle),
  ];
  const actions = container.resolve<ActionPlugin>(ActionPlugin.symbol);
  const queries = container.resolve<QueryRegistry>(QueryRegistry.symbol);
  queries.register(ReadPresentationActionsQuery, (group) => actions.list(group));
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
  adapters: { readonly scroller?: new (...args: never[]) => Scroller },
  renderOnly?: boolean,
): { readonly scroller: Scroller; readonly scrollManager: ScrollManager } {
  const bound = !renderOnly && container.hasBinding(Scroller.symbol);
  const adapter = bound || renderOnly ? undefined : adapters.scroller;
  if (!bound) container.register(Scroller.symbol, adapter ?? HeadlessScroller, Scope.Singleton);
  const scroller = container.resolve<Scroller>(Scroller.symbol);
  // A Workbook can outlive several host resizes. The first resize notification arrives after session restore.
  const size = scroller.readViewportSize?.() ?? viewport;
  const scrollManager = new ScrollManager(size.width, size.height);
  container.registerInstance(ScrollManager.symbol, scrollManager);
  if (!renderOnly && (adapter || bound)) scrollManager.addPublisher(scroller.getPublisher());
  return { scroller, scrollManager };
}

/** Connect an editor's history contract to the action and shortcut registries of this mount. */
export function bindHistoryActions(
  container: Container, lifecycle: EditorLifecycleStack, history: Parameters<typeof registerHistoryActions>[3],
): void {
  lifecycle.add(registerHistoryActions(
    container.resolve(ActionPlugin.symbol), container.resolve(ShortcutPlugin.symbol),
    container.resolve(I18nPlugin.symbol), history,
  ));
}
