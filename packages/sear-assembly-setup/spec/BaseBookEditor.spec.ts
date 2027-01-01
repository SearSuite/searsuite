import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { type Container } from '@searsuite/sear-foundation-di';
import { HeadlessKeyboardRouter } from '@searsuite/sear-render-input';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { createBaseSnapshot } from '@searsuite/sear-domain-base';
import { BaseKernel, createBaseBook } from '@searsuite/sear-assembly-base-kernel';
import {
  ChangeBaseTableCommand,
  ReadBaseNavigationQuery,
  SelectBaseViewCommand,
  ToggleBaseTableCommand,
} from '@searsuite/sear-assembly-base';
import { LabelNode } from '@searsuite/sear-render-node';
import { HeadlessRenderContext } from '@searsuite/sear-render-context';
import { CursorToken, HeadlessCursorEngine } from '@searsuite/sear-render-cursor';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import { Platform } from '@searsuite/sear-foundation-platform';
import {
  BaseView, BaseViewportObservation, type BaseViewSetupContext,
  BaseBookConnection,
  BaseBookNavigationView,
  type BaseBookNavigationFrame,
  ClickBaseNavigationCommand,
  HoverBaseNavigationCommand,
  ReadBaseViewportQuery,
  RenderBaseCommand,
  ResizeBaseViewportCommand,
  ScrollBaseNavigationCommand,
  createBaseBookEditor,
} from '../src';

function fixture() {
  const documentState = createBaseSnapshot();
  for (const id of ['a', 'b']) {
    documentState.tableOrder.push(id);
    documentState.tables[id] = {
      name: id,
      primaryFieldId: 'title',
      fields: { title: { name: 'Title', type: 'text' } },
      fieldOrder: ['title'],
      records: {},
      recordOrder: [],
      viewOrder: ['all', 'board'],
      views: {
        all: { name: 'All', type: 'grid', visibleFieldIds: ['title'], sort: [] },
        board: { name: 'Board', type: 'kanban', visibleFieldIds: ['title'], sort: [] },
      },
    };
  }
  return createBaseBook({ documentState, adapters: { platform: NodePlatform } });
}

const viewport = { width: 400, height: 260, rasterScale: 2 };
function mountOptions({ commands, queries, observations }: BaseBookConnection, context = new HeadlessRenderContext()) {
  const frames: BaseBookNavigationFrame[] = [];
  @Injectable()
  class TestNavigation extends BaseBookNavigationView {
    public render(frame: BaseBookNavigationFrame) {
      frames.push(frame);
      return [];
    }
  }
  return {
    views: { navigation: TestNavigation },
    frames,
    commands: { run: commands.run.bind(commands) },
    queries: { run: queries.run.bind(queries) },
    observations: { subscribe: observations.subscribe.bind(observations) },
    viewport,
    adapters: { platform: NodePlatform, createRenderContext: () => context },
  };
}

test('uses the environment platform before creating the view surface', () => {
  const book = fixture();
  const chosen = new NodePlatform();
  const createRenderContext = jest.fn(() => new HeadlessRenderContext());
  const editor = createBaseBookEditor({
    ...mountOptions(book),
    adapters: {
      get platform(): never { throw new Error('disabled platform'); },
      registerEnvironment(container) { container.registerBorrowedInstance(Platform.symbol, chosen); },
      createRenderContext,
    },
  });
  try {
    expect(createRenderContext).toHaveBeenCalledWith(chosen);
    editor.commands.run(ClickBaseNavigationCommand, { x: 20, y: 112 });
    expect(book.queries.run(ReadBaseNavigationQuery, undefined).tableId).toBe('b');
  } finally { editor.destroy(); book.destroy(); }
});

test('the whole table row selects another table or toggles the active table', () => {
  const book = fixture();
  const editor = createBaseBookEditor(mountOptions(book));
  const click = (x: number) => editor.commands.run(ClickBaseNavigationCommand, { x, y: 112 });
  const read = () => book.queries.run(ReadBaseNavigationQuery, undefined);
  try {
    click(20);
    expect(read().tableId).toBe('b');
    expect(read().tables[1].expanded).toBe(true);
    click(110);
    expect(read().tables[1].expanded).toBe(false);
    click(20);
    expect(read().tables[1].expanded).toBe(true);
    expect(read().viewId).toBe('all');
  } finally {
    editor.destroy();
    book.destroy();
  }
});

test('navigation resolves the same pointer against table, viewport and scroll changes', () => {
  const book = fixture();
  const options = mountOptions(book);
  const apply = jest.fn();
  const unmount = jest.fn();
  @Injectable()
  class Adapter extends HeadlessCursorEngine {
    public override apply = apply;
    public override unmount = unmount;
  }
  const editor = createBaseBookEditor({ ...options, adapters: { ...options.adapters, cursorEngine: Adapter } });
  try {
    editor.commands.run(HoverBaseNavigationCommand, { x: 100, y: 176 });
    expect(apply).toHaveBeenLastCalledWith(CursorToken.Pointer);
    expect(options.frames.at(-1)?.rows[5].hovered).toBe(true);
    book.commands.run(ToggleBaseTableCommand, { tableId: 'a' });
    expect(apply).toHaveBeenLastCalledWith(CursorToken.Default);
    book.commands.run(ToggleBaseTableCommand, { tableId: 'a' });
    expect(apply).toHaveBeenLastCalledWith(CursorToken.Pointer);
    editor.commands.run(ResizeBaseViewportCommand, { ...viewport, width: 100 });
    expect(apply).toHaveBeenLastCalledWith(CursorToken.Default);
    editor.commands.run(ResizeBaseViewportCommand, { ...viewport, height: 96 });
    editor.commands.run(HoverBaseNavigationCommand, { x: 80, y: 16 });
    editor.commands.run(ScrollBaseNavigationCommand, 96);
    expect(options.frames.at(-1)?.rows[0]).toMatchObject({ tableId: 'b', hovered: true });
    expect(apply).toHaveBeenLastCalledWith(CursorToken.Pointer);
    editor.commands.run(HoverBaseNavigationCommand, { x: -1, y: -1 });
    expect(apply).toHaveBeenLastCalledWith(CursorToken.Default);
    expect(options.frames.at(-1)?.rows.some((row) => row.hovered)).toBe(false);
  } finally {
    editor.destroy();
    book.destroy();
  }
  expect(unmount).toHaveBeenCalledTimes(1);
});

test('only three bound methods enter view DI, even when the host passes full registries', () => {
  const book = fixture();
  const frames: BaseBookNavigationFrame[] = [];
  const destroy = jest.fn();
  @Injectable()
  class Navigation extends BaseBookNavigationView {
    public constructor(@Inject(BaseBookConnection.symbol) source: BaseBookConnection) {
      super();
      expect(Object.keys(source).sort()).toEqual(['commands', 'observations', 'queries']);
      expect(Object.keys(source.commands)).toEqual(['run']);
      expect(Object.keys(source.queries)).toEqual(['run']);
      expect(Object.keys(source.observations)).toEqual(['subscribe']);
      expect(Object.isFrozen(source)).toBe(true);
    }
    public render(frame: BaseBookNavigationFrame) {
      frames.push(frame);
      return [];
    }
    public destroy() {
      destroy();
    }
  }
  const editor = createBaseBookEditor({
    ...mountOptions(book),
    commands: book.commands,
    observations: book.observations,
    queries: book.queries,
    views: { navigation: Navigation },
  });
  expect(frames).toHaveLength(1);
  editor.commands.run(HoverBaseNavigationCommand, { x: 80, y: 80 });
  expect(frames.at(-1)?.rows[2].hovered).toBe(true);
  editor.commands.run(ClickBaseNavigationCommand, { x: 80, y: 80 });
  expect(book.queries.run(ReadBaseNavigationQuery, undefined).viewId).toBe('board');
  expect(frames.at(-1)?.rows[2].selected).toBe(true);
  editor.commands.run(ClickBaseNavigationCommand, { x: 20, y: 16 });
  expect(frames.at(-1)?.rows[0]).toMatchObject({ selected: true, expanded: false });
  const count = frames.length;
  editor.destroy();
  editor.destroy();
  expect(destroy).toHaveBeenCalledTimes(1);
  book.commands.run(ToggleBaseTableCommand, { tableId: 'a' });
  expect(frames).toHaveLength(count);
  expect(() => editor.commands.run(RenderBaseCommand, undefined)).toThrow(/destroyed/);
  book.destroy();
});

test('two presentations share selection but never share geometry or command registrations', () => {
  const book = fixture();
  const ids = book.commands.getRegisteredCommandIds();
  const context = new HeadlessRenderContext();
  const options = mountOptions(book, context);
  const first = createBaseBookEditor({ ...options, viewport: { ...viewport, height: 108 } });
  const second = createBaseBookEditor({ ...mountOptions(book), navigationWidth: 180 });
  const read = (editor: typeof first) => editor.queries.run(ReadBaseViewportQuery, undefined);
  expect(options.frames[0].rows[0].name).toBe('a');
  first.commands.run(ScrollBaseNavigationCommand, 64);
  expect(read(first).scrollTop).toBe(64);
  expect(read(second)).toMatchObject({ scrollTop: 0, navigationWidth: 180 });
  second.commands.run(ClickBaseNavigationCommand, { x: 90, y: 176 });
  expect(read(first).scrollTop).toBe(84);
  expect(book.queries.run(ReadBaseNavigationQuery, undefined)).toMatchObject({ tableId: 'b', viewId: 'board' });
  expect(book.commands.getRegisteredCommandIds()).toEqual(ids);
  expect(book.queries.has(ReadBaseViewportQuery)).toBe(false);
  expect(() => first.queries.run(ReadBaseNavigationQuery, undefined)).toThrow(/no query/);
  first.destroy();
  second.destroy();
  book.commands.run(ChangeBaseTableCommand, { tableId: 'b', change: { action: 'update', name: 'Renamed' } });
  book.commands.run(ToggleBaseTableCommand, { tableId: 'a' });
  const mounted = mountOptions(book, context);
  const next = createBaseBookEditor({ ...mounted, renderOnly: true });
  expect(mounted.frames[0].rows[1].name).toBe('Renamed');
  expect(book.queries.run(ReadBaseNavigationQuery, undefined).viewId).toBe('board');
  expect(read(next).scrollTop).toBe(0);
  next.destroy();
  book.destroy();
});

test('partial setup removes input and observation listeners and allows remount on the same book', () => {
  const book = fixture();
  const context = new HeadlessRenderContext();
  const firstDispose = jest.fn();
  jest
    .spyOn(context, 'addEventListener')
    .mockReturnValueOnce(firstDispose)
    .mockImplementationOnce(() => {
      throw new Error('input failed');
    });
  const paint = jest.spyOn(context, 'beginFrame');
  expect(() => createBaseBookEditor(mountOptions(book, context))).toThrow('input failed');
  expect(firstDispose).toHaveBeenCalledTimes(1);
  book.commands.run(SelectBaseViewCommand, { tableId: 'b', viewId: 'board' });
  expect(paint).toHaveBeenCalledTimes(1);
  const editor = createBaseBookEditor(mountOptions(book, context));
  expect(paint).toHaveBeenCalledTimes(2);
  const read = () => editor.queries.run(ReadBaseViewportQuery, undefined);
  expect(() => editor.commands.run(ResizeBaseViewportCommand, { ...viewport, width: 0 })).toThrow(/viewport/);
  expect(() => editor.commands.run(ScrollBaseNavigationCommand, NaN)).toThrow(/scroll/);
  expect(read()).toMatchObject(viewport);
  editor.commands.run(ResizeBaseViewportCommand, { ...viewport, width: 120, height: 100 });
  expect(read()).toMatchObject({ navigationWidth: 120, scrollTop: 92 });
  editor.destroy();
  book.destroy();
});

test('render-only empty presentation omits input registration and reacts to the first insert', () => {
  const book = createBaseBook({ documentState: createBaseSnapshot(), adapters: { platform: NodePlatform } });
  const context = new HeadlessRenderContext();
  const inputs = jest.spyOn(context, 'addEventListener');
  const options = mountOptions(book, context);
  const editor = createBaseBookEditor({ ...options, renderOnly: true });
  expect(inputs).not.toHaveBeenCalled();
  expect(options.frames[0].empty).toBe(true);
  book.commands.run(ChangeBaseTableCommand, {
    tableId: 't',
    change: {
      action: 'insert',
      value: {
        name: 'Only',
        primaryFieldId: 'title',
        fieldOrder: ['title'],
        fields: { title: { type: 'text', name: 'Title' } },
        recordOrder: [],
        records: {},
        views: {},
        viewOrder: [],
      },
    },
  });
  expect(options.frames.at(-1)?.rows[0].name).toBe('Only');
  editor.destroy();
  book.destroy();
});

test('view extensions cannot resolve the business kernel through the presentation container', () => {
  @Injectable()
  class InvalidView extends BaseBookNavigationView {
    public constructor(@Inject(BaseKernel.symbol) _kernel: BaseKernel) {
      super();
    }
    public render() { return []; }
  }
  const book = fixture();
  expect(() => createBaseBookEditor({ ...mountOptions(book), views: { navigation: InvalidView } })).toThrow(
    /No binding.*BaseKernel/,
  );
  expect(book.queries.run(ReadBaseNavigationQuery, undefined).tableId).toBe('a');
  book.destroy();
});

test('a missing platform view fails before acquiring a render target or subscribing to the book', () => {
  const book = fixture();
  const options = mountOptions(book);
  const acquire = jest.spyOn(options.adapters, 'createRenderContext');
  expect(() => createBaseBookEditor({ ...options, views: undefined as never })).toThrow(/navigation view/);
  expect(acquire).not.toHaveBeenCalled();
  expect(book.queries.run(ReadBaseNavigationQuery, undefined).tableId).toBe('a');
  book.destroy();
});

test('a failed initial scene releases nodes and subscriptions without disposing the book', () => {
  const book = fixture();
  const context = new HeadlessRenderContext();
  const dispose = jest.fn();
  class TestLabel extends LabelNode {
    protected override onDisposed(): void { dispose(); }
  }
  const node = new TestLabel({ x: 0, y: 0, width: 30, height: 20 }, {
    nodeKey: 'test-title', text: 'Label', font: '12px sans-serif', baseline: 12,
  });
  const render = jest.fn(() => [node]);
  @Injectable()
  class FailingNavigation extends BaseBookNavigationView {
    public render = render;
  }
  jest.spyOn(context, 'fillText').mockImplementationOnce(() => { throw new Error('render failed'); });
  expect(() => createBaseBookEditor({
    ...mountOptions(book, context), views: { navigation: FailingNavigation },
  })).toThrow('render failed');
  expect(dispose).toHaveBeenCalledTimes(1);
  book.commands.run(ToggleBaseTableCommand, { tableId: 'a' });
  expect(render).toHaveBeenCalledTimes(1);
  book.destroy();
});

test('navigation owns unmodified arrow keys and releases its keyboard on teardown', () => {
  const book = fixture();
  const options = mountOptions(book);
  let keyboard!: HeadlessKeyboardRouter;
  @Injectable()
  class NavigationKeyboard extends HeadlessKeyboardRouter {
    public constructor() {
      super();
      keyboard = this;
    }
  }
  const editor = createBaseBookEditor({ ...options, adapters: { ...options.adapters, keyboardRouter: NavigationKeyboard } });
  const current = () => book.queries.run(ReadBaseNavigationQuery, undefined);
  try {
    expect(keyboard.dispatch({ key: 'ArrowDown', ctrlKey: true })).toBe(false);
    expect(keyboard.dispatch({ key: 'ArrowDown' })).toBe(true);
    expect(current()).toMatchObject({ tableId: 'a', viewId: 'board' });
    expect(keyboard.dispatch({ key: 'ArrowDown' })).toBe(true);
    expect(current()).toMatchObject({ tableId: 'b', viewId: 'all' });
    expect(keyboard.dispatch({ key: 'ArrowUp' })).toBe(true);
    expect(current()).toMatchObject({ tableId: 'a', viewId: 'board' });
  } finally {
    editor.destroy();
    book.destroy();
  }
  expect(keyboard.dispatch({ key: 'ArrowDown' })).toBe(false);
});

test('Base mounts ordered view layers in one frame and publishes only changed viewport snapshots', () => {
  const book = fixture();
  const calls: string[] = [];
  const context = new HeadlessRenderContext();
  const paint = jest.spyOn(context, 'beginFrame');
  const release = jest.fn();
  @Injectable()
  class Later extends BaseView {
    public static readonly symbol = Symbol('later');
    public constructor() { super(new PluginKey('later')); }
    public override readonly depth = -1;
    public configure() { calls.push('configure b'); }
    public initialize() { calls.push('initialize b'); }
    public start() { calls.push('start b'); }
    public renderLayer() {
      calls.push('paint b');
      return { clip: { x: 0, y: 0, width: 40, height: 40 }, nodes: [] };
    }
    public destroyView() { calls.push('destroy b'); }
  }
  @Injectable()
  class First extends BaseView {
    public static readonly symbol = Symbol('first');
    public static registerServices({ container }: { container: Container }) {
      expect(container.hasBinding(Later.symbol)).toBe(true);
    }
    public constructor(@Inject(Later.symbol) later: Later) {
      super(new PluginKey('first'));
      expect(later).toBeInstanceOf(Later);
    }
    public configure({ runtime }: BaseViewSetupContext) {
      expect(Object.keys(runtime.book).sort()).toEqual(['commands', 'observations', 'queries']);
      calls.push('configure a');
    }
    public initialize({ runtime }: BaseViewSetupContext) {
      const initial = runtime.queries.run(ReadBaseViewportQuery, undefined);
      expect(initial).toMatchObject(viewport);
      expect(runtime.observations.getSnapshot(BaseViewportObservation)).toEqual(initial);
      calls.push('initialize a');
    }
    public start() { calls.push('start a'); }
    public renderLayer() {
      calls.push('paint a');
      return { clip: { x: 40, y: 0, width: 10, height: 10 }, nodes: [] };
    }
    public destroyView() { release(); calls.push('destroy a'); }
  }
  const editor = createBaseBookEditor({ ...mountOptions(book, context), viewExtensions: [First, Later] });
  expect(calls).toEqual(['configure a', 'configure b', 'initialize a', 'initialize b', 'paint b', 'paint a', 'start a', 'start b']);
  expect(paint).toHaveBeenCalledTimes(1);
  const observe = jest.fn();
  const stop = editor.observations.subscribe(BaseViewportObservation, observe);
  expect(editor.observations.getSnapshot(BaseViewportObservation)).toMatchObject(viewport);
  observe.mockClear();
  editor.commands.run(RenderBaseCommand, undefined);
  expect(observe).not.toHaveBeenCalled();
  editor.commands.run(ResizeBaseViewportCommand, { ...viewport, width: 100 });
  expect(observe).toHaveBeenCalledTimes(1);
  expect(observe).toHaveBeenCalledWith(expect.objectContaining({ width: 100, navigationWidth: 100 }));
  stop();
  editor.destroy();
  editor.destroy();
  expect(calls.slice(-2)).toEqual(['destroy b', 'destroy a']);
  expect(release).toHaveBeenCalledTimes(1);
  book.destroy();
});
