import { createBaseBook } from '@searsuite/sear-assembly-base-kernel';
import { PluginKey, PresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { createEmptySheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import { createBaseSnapshot } from '@searsuite/sear-domain-base';
import { Inject, Injectable, type Container } from '@searsuite/sear-foundation-di';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import { HeadlessOffScreenRenderContext, HeadlessHitRenderContext, HeadlessRenderContext } from '@searsuite/sear-render-context';
import { ReadPresentationActionsQuery, ActionPlugin, ThemePlugin, I18nPlugin, OverlayPlugin } from '@searsuite/sear-render';
import { ZoomPlugin, ViewportPlugin, RenderInvalidationPlugin, HeadlessScroller, ScrollPlugin, ScrollUnit } from '@searsuite/sear-render-scroll';
import { DragPlugin, PointerPlugin, CursorPlugin, CursorToken, HeadlessCursorEngine } from '@searsuite/sear-render-cursor';
import { HeadlessEventRegistrar } from '@searsuite/sear-render-event-engine';
import { ClipboardPlugin, FocusPlugin, ShortcutPlugin, HeadlessKeyboardRouter, HeadlessPointerCapture, HeadlessTextInput } from '@searsuite/sear-render-input';
import { BaseView, BoardView, DocView, SheetView, BaseBookNavigationView, createBaseBookEditor, createBoardEditor, createDocEditor, createSheetEditor } from '../src';
import { createSheetEditorHarness } from './support/SheetEditorHarness';

const adapters = {
  platform: NodePlatform,
  createRenderContext: () => new HeadlessRenderContext(),
  cursorEngine: HeadlessCursorEngine,
  keyboardRouter: HeadlessKeyboardRouter,
  pointerCapture: HeadlessPointerCapture,
  textInput: HeadlessTextInput,
  eventRegistrar: HeadlessEventRegistrar,
};
const viewport = { width: 320, height: 220, rasterScale: 1 };

@Injectable()
class Navigation extends BaseBookNavigationView {
  public render() { return []; }
}

function feature() {
  const instances: CursorPlugin[] = [];
  const services: object[][] = [];
  const scrolls: ScrollPlugin[] = [];
  const release = jest.fn();
  @Injectable()
  class Corner extends PresentationPlugin {
    public static readonly symbol = Symbol('corner');
    readonly #cursor: CursorPlugin;
    readonly #scroll: ScrollPlugin;
    readonly #services: object[];

    public constructor(
      @Inject(CursorPlugin.symbol) cursor: CursorPlugin,
      @Inject(PointerPlugin.symbol) pointer: PointerPlugin,
      @Inject(DragPlugin.symbol) drag: DragPlugin,
      @Inject(ScrollPlugin.symbol) scroll: ScrollPlugin,
      @Inject(FocusPlugin.symbol) focus: FocusPlugin,
      @Inject(ShortcutPlugin.symbol) shortcuts: ShortcutPlugin,
      @Inject(ClipboardPlugin.symbol) clipboard: ClipboardPlugin,
      @Inject(I18nPlugin.symbol) i18n: I18nPlugin,
      @Inject(ThemePlugin.symbol) theme: ThemePlugin,
      @Inject(OverlayPlugin.symbol) overlay: OverlayPlugin,
      @Inject(ViewportPlugin.symbol) viewport: ViewportPlugin,
      @Inject(RenderInvalidationPlugin.symbol) invalidation: RenderInvalidationPlugin,
      @Inject(ZoomPlugin.symbol) zoom: ZoomPlugin,
      @Inject(ActionPlugin.symbol) actions: ActionPlugin,
    ) {
      super(new PluginKey('corner'));
      this.#cursor = cursor;
      this.#scroll = scroll;
      this.#services = [cursor, pointer, drag, scroll, focus, shortcuts, clipboard, i18n, theme, overlay, viewport, invalidation, zoom, actions];
    }
    protected onInitialize() {
      services.push(this.#services);
      instances.push(this.#cursor);
      scrolls.push(this.#scroll);
      const unregister = this.#cursor.register({
        key: this.key.key,
        priority: 1000,
        token: CursorToken.Pointer,
        test: ({ x, y }) => x < 24 && y < 24,
      });
      const stopScroll = this.#scroll.register({
        key: this.key.key,
        priority: 1000,
        contains: ({ x, y }) => x < 24 && y < 24,
        onScroll: () => true,
      });
      return () => {
        stopScroll();
        unregister();
        release();
      };
    }
  }
  return { Corner, release, instances, services, scrolls };
}

test('the same feature plugin mounts on all four editors and each surface owns fourteen independent infrastructure plugins', () => {
  const { Corner, release, instances, services, scrolls } = feature();
  const config = { viewport, adapters, presentationPlugins: [Corner] };
  const book = createBaseBook({ documentState: createBaseSnapshot(), adapters });
  const sheet = createSheetEditorHarness(undefined, { presentationPlugins: [Corner] }).editor;
  const doc = createDocEditor({ ...config, documentState: { document: [] } });
  const board = createBoardEditor({ ...config, documentState: { nodes: [] } });
  const base = createBaseBookEditor({ ...book, ...config, views: { navigation: Navigation } });
  expect(new Set(services.flat()).size).toBe(56);
  for (const editor of [doc, sheet, board, base]) {
    expect(editor.queries.run(ReadPresentationActionsQuery, 'history')).toMatchObject([
      { key: 'history.undo', enabled: false }, { key: 'history.redo', enabled: false },
    ]);
  }
  const input = { position: { x: 10, y: 10 }, deltaX: 1, deltaY: 1, unit: ScrollUnit.Pixel };
  for (const scroll of scrolls) {
    expect(scroll.dispatch(input)).toBe(true);
    expect(() => scroll.register({ key: 'late', priority: 1, onScroll: () => true })).toThrow();
  }
  for (const cursor of instances) {
    expect(cursor.resolve({ x: 10, y: 10 })).toBe(CursorToken.Pointer);
  }
  sheet.destroy();
  expect(scrolls[0].dispatch(input)).toBe(false);
  expect(scrolls[1].dispatch(input)).toBe(true);
  expect(release).toHaveBeenCalledTimes(1);
  expect(instances[0].resolve({ x: 10, y: 10 })).toBe(CursorToken.Default);
  expect(instances[1].resolve({ x: 10, y: 10 })).toBe(CursorToken.Pointer);
  doc.destroy();
  board.destroy();
  base.destroy();
  book.destroy();
  expect(release).toHaveBeenCalledTimes(4);
});

test('preflights duplicate plugins, unwinds an initialization failure and allows a clean remount', () => {
  const { Corner, release } = feature();
  const config = { viewport, adapters, documentState: { nodes: [] } };
  expect(() => createBoardEditor({ ...config, presentationPlugins: [Corner, Corner] })).toThrow(/Duplicate presentation plugin/);
  expect(release).not.toHaveBeenCalled();
  @Injectable()
  class Broken extends PresentationPlugin {
    public static readonly symbol = Symbol('broken');
    public constructor() { super(new PluginKey('broken')); }
    protected onInitialize(): never { throw new Error('init failed'); }
  }
  expect(() => createBoardEditor({ ...config, presentationPlugins: [Corner, Broken] })).toThrow('init failed');
  expect(release).toHaveBeenCalledTimes(1);
  createBoardEditor({ ...config, presentationPlugins: [Corner] }).destroy();
  expect(release).toHaveBeenCalledTimes(2);
});

test('render-only mounts keep feature services without instantiating host input or scroll adapters', () => {
  const { Corner, release, services } = feature();
  const native = jest.fn();
  @Injectable()
  class NativeCursor extends HeadlessCursorEngine {
    constructor() { super(); native(); }
  }
  @Injectable()
  class NativeKeyboard extends HeadlessKeyboardRouter {
    constructor() { super(); native(); }
  }
  @Injectable()
  class NativeScroller extends HeadlessScroller {
    constructor() { super(); native(); }
  }
  const config = {
    viewport,
    renderOnly: true,
    adapters: {
      ...adapters,
      cursorEngine: NativeCursor,
      keyboardRouter: NativeKeyboard,
      scroller: NativeScroller,
      createRenderContexts: () => ({
        renderContext: new HeadlessRenderContext(),
        offScreenRenderContext: new HeadlessOffScreenRenderContext(),
        hitRenderContext: new HeadlessHitRenderContext(),
      }),
    },
    presentationPlugins: [Corner],
  };
  const book = createBaseBook({ documentState: createBaseSnapshot(), adapters });
  const sheet = createSheetEditor({ ...config, sheetState: createEmptySheetDocumentState(4, 4) });
  const doc = createDocEditor({ ...config, documentState: { document: [] } });
  const board = createBoardEditor({ ...config, documentState: { nodes: [] } });
  const base = createBaseBookEditor({ ...book, ...config, views: { navigation: Navigation } });
  expect(new Set(services.flat()).size).toBe(56);
  for (const editor of [sheet, doc, board, base, book]) editor.destroy();
  expect(native).not.toHaveBeenCalled();
  expect(release).toHaveBeenCalledTimes(4);
});

test('every view sees live injected presentation plugins and releases before its dependencies exactly once', () => {
  const calls: string[] = [];
  const mounts: object[] = [];
  let fail = false;
  @Injectable()
  class Feature extends PresentationPlugin {
    public static readonly symbol = Symbol('feature');
    public constructor() { super(new PluginKey('feature')); }
    protected onInitialize() {
      mounts.push(this);
      calls.push('plugin');
      return () => calls.push('dispose');
    }
  }

  function checkBindings({ container }: { container: Container }) {
    expect(container.hasBinding(PointerPlugin.symbol)).toBe(true);
    expect(container.hasBinding(Feature.symbol)).toBe(true);
    calls.push('services');
  }

  function checkInjection(plugin: Feature) {
    expect(plugin).toBe(mounts.at(-1));
    calls.push('construct');
  }

  function initialize() {
    calls.push('initialize');
    if (fail) throw new Error('view setup failed');
  }

  @Injectable()
  class SheetProbe extends SheetView {
    public static readonly symbol = Symbol('SheetProbe');
    public static readonly registerServices = checkBindings;
    public constructor(@Inject(Feature.symbol) plugin: Feature) {
      super(new PluginKey('SheetProbe'));
      checkInjection(plugin);
    }
    public configure() { calls.push('configure'); }
    public readonly initialize = initialize;
    public start() { calls.push('start'); }
    public destroyView() { calls.push('destroy'); }
  }

  @Injectable()
  class DocProbe extends DocView {
    public static readonly symbol = Symbol('DocProbe');
    public static readonly registerServices = checkBindings;
    public constructor(@Inject(Feature.symbol) plugin: Feature) {
      super(new PluginKey('DocProbe'));
      checkInjection(plugin);
    }
    public configure() { calls.push('configure'); }
    public readonly initialize = initialize;
    public start() { calls.push('start'); }
    public destroyView() { calls.push('destroy'); }
  }

  @Injectable()
  class BoardProbe extends BoardView {
    public static readonly symbol = Symbol('BoardProbe');
    public static readonly registerServices = checkBindings;
    public constructor(@Inject(Feature.symbol) plugin: Feature) {
      super(new PluginKey('BoardProbe'));
      checkInjection(plugin);
    }
    public configure() { calls.push('configure'); }
    public readonly initialize = initialize;
    public start() { calls.push('start'); }
    public destroyView() { calls.push('destroy'); }
  }

  @Injectable()
  class BaseProbe extends BaseView {
    public static readonly symbol = Symbol('BaseProbe');
    public static readonly registerServices = checkBindings;
    public constructor(@Inject(Feature.symbol) plugin: Feature) {
      super(new PluginKey('BaseProbe'));
      checkInjection(plugin);
    }
    public configure() { calls.push('configure'); }
    public readonly initialize = initialize;
    public start() { calls.push('start'); }
    public destroyView() { calls.push('destroy'); }
  }

  const config = { adapters, viewport, presentationPlugins: [Feature] };
  const book = createBaseBook({ documentState: createBaseSnapshot(), adapters });
  const create = [
    () => createSheetEditorHarness(undefined, { presentationPlugins: [Feature], viewExtensions: [SheetProbe] }).editor,
    () => createDocEditor({ ...config, documentState: { document: [] }, viewExtensions: [DocProbe] }),
    () => createBoardEditor({ ...config, documentState: { nodes: [] }, viewExtensions: [BoardProbe] }),
    () => createBaseBookEditor({ ...book, ...config, views: { navigation: Navigation }, viewExtensions: [BaseProbe] }),
  ];
  const setup = ['services', 'plugin', 'construct', 'configure', 'initialize'];
  try {
    for (const mount of create) {
      calls.length = 0;
      fail = true;
      expect(mount).toThrow('view setup failed');
      expect(calls).toEqual([...setup, 'destroy', 'dispose']);
      calls.length = 0;
      fail = false;
      const editor = mount();
      editor.destroy();
      editor.destroy();
      expect(calls).toEqual([...setup, 'start', 'destroy', 'dispose']);
    }
    expect(new Set(mounts).size).toBe(8);
  } finally {
    book.destroy();
  }
});
