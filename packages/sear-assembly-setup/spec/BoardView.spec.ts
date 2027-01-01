import {
  BoardDocView,
  BoardGridView,
  BoardSheetView,
  BoardSelectionView,
  BoardResizeCorner,
  BoardSelectionObservation,
  BoardPanGesturePhase,
  BoardPanGestureObservation,
  HandleBoardPanGestureCommand,
  ReadBoardSelectionQuery,
  BeginBoardGestureCommand,
  UpdateBoardGestureCommand,
  EndBoardGestureCommand,
  CancelBoardGestureCommand,
  SetBoardSelectionCommand,
  RenderBoardCommand,
  BoardView,
  createBoardEditor,
  createEmbeddedBoardViewFactory,
  PanBoardCameraCommand,
  ResizeBoardViewportCommand,
  ZoomBoardCameraCommand,
} from '../src';
import {
  AddBoardNodeCommand,
  BoardChangesObservation,
  ReadBoardDocumentQuery,
  RemoveBoardNodeCommand,
  UpdateBoardNodeCommand,
} from '@searsuite/sear-assembly-board';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable, type Container } from '@searsuite/sear-foundation-di';
import { type EmbeddedEditorViewFactory, type EventWithOffset } from '@searsuite/sear-render-context';
import { ShortcutPlugin } from '@searsuite/sear-render-input';
import { CursorEngine, CursorPlugin, CursorToken, DragPlugin } from '@searsuite/sear-render-cursor';
import { BoardPanPlugin } from '../src/board/runtimePlugin/pan/BoardPanPlugin';
import { type BoardViewFrame, type SearCoreBoard } from '@searsuite/sear-assembly-core';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';
import { defineQuery, type BoardCommandBus, type QueryRegistry } from '@searsuite/sear-assembly-commands';
import { createBoardNodeOTOperation } from '@searsuite/sear-domain-ot';
import { BoardNodeType } from '@searsuite/sear-domain-board';
import { CircleNode, DotGridNode, FixBoxNode, RectOutlineNode, RenderNode, type NodeProperties } from '@searsuite/sear-render-node';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import * as embeddedFactories from '../src/embedded/createEmbeddedEditorViews';
import { EmbeddedEditorViewRegistry, HeadlessRenderContext } from '@searsuite/sear-render-context';

@Injectable()
class FixtureResourceView extends BoardView {
  public static readonly symbol = Symbol.for('FixtureResourceView');
  public static readonly optionsSymbol = Symbol.for('FixtureResourceView.Options');

  public constructor(
    @Inject(FixtureResourceView.optionsSymbol) private readonly factories: readonly EmbeddedEditorViewFactory[],
  ) {
    super(new PluginKey('FixtureResourceView'));
  }

  public registerEmbeddedViews(): readonly EmbeddedEditorViewFactory[] {
    return this.factories;
  }
}

function fixtureAdapters(factories: readonly EmbeddedEditorViewFactory[]) {
  return {
    platform: NodePlatform,
    createRenderContext: () => new HeadlessRenderContext(),
    registerEnvironment(container: Container) {
      container.registerBorrowedInstance(FixtureResourceView.optionsSymbol, factories);
    },
  };
}

describe('Board visual composition', () => {
  it('culls, retains and disposes child views with shared committed state', () => {
    const render = jest.fn(),
      destroy = jest.fn();
    const mount = jest.fn(() => ({ prepare: render, destroy }));
    const editor = createBoardEditor({
      adapters: fixtureAdapters([{ type: BoardNodeType.Doc, mount }]),
      documentState: { nodes: [] },
      viewport: { width: 400, height: 400, rasterScale: 1 },
      viewExtensions: [FixtureResourceView],
    });
    const { result: id } = editor.commands.run(AddBoardNodeCommand, {
      type: BoardNodeType.Doc,
      resourceId: 'd',
      x: -500,
      y: 0,
      width: 100,
      height: 100,
      zIndex: 0,
    });
    expect(mount).not.toHaveBeenCalled();
    editor.commands.run(PanBoardCameraCommand, { x: -550, y: 0 });
    expect(mount).toHaveBeenCalledTimes(1);
    editor.commands.run(ZoomBoardCameraCommand, { zoom: 2, anchor: { x: 80, y: 80 } });
    expect(mount).toHaveBeenCalledTimes(1);
    editor.commands.run(UpdateBoardNodeCommand, { id, geometry: { x: -480 } });
    expect(mount).toHaveBeenCalledTimes(1);
    expect(editor.queries.run(ReadBoardDocumentQuery, undefined).nodes[0]?.width).toBe(100);
    editor.commands.run(RemoveBoardNodeCommand, id);
    expect(destroy).toHaveBeenCalledTimes(1);
    editor.destroy();
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('paints a resource shadow at the visible edge and clips its body to the rounded contour', () => {
    const context = new HeadlessRenderContext();
    const clip = jest.spyOn(context, 'clip');
    const fill = jest.spyOn(context, 'setFillStyle');
    const render = jest.fn(() => expect(clip).toHaveBeenCalledTimes(1));
    const node = {
      id: 'd',
      resourceId: 'doc',
      type: BoardNodeType.Doc,
      x: 104,
      y: 20,
      width: 80,
      height: 60,
      zIndex: 0,
    };
    const editor = createBoardEditor({
      adapters: {
        ...fixtureAdapters([{ type: BoardNodeType.Doc, mount: () => ({ prepare: render, destroy: jest.fn() }) }]),
        createRenderContext: () => context,
      },
      documentState: { nodes: [node] },
      viewport: { width: 100, height: 100, rasterScale: 1 },
      viewExtensions: [FixtureResourceView],
    });
    expect(render).toHaveBeenCalledTimes(1);
    expect(
      fill.mock.calls.filter(([color]) => typeof color === 'string' && color.startsWith('rgba(30,38,52,')),
    ).toHaveLength(8);
    expect(fill).toHaveBeenLastCalledWith('#ffffff');
    expect(editor.queries.run(ReadBoardDocumentQuery, undefined)).toEqual({ nodes: [node] });
    editor.commands.run(PanBoardCameraCommand, { x: -20, y: 0 });
    expect(render).toHaveBeenCalledTimes(1);
    editor.destroy();
  });

  it('releases the old presentation when OT replaces a placement resource at the same id', () => {
    const destroyOriginal = jest.fn();
    const destroyReplacement = jest.fn();
    const mount = jest.fn(({ reference }: { reference: { resourceId: string } }) => ({
      prepare: jest.fn(),
      destroy: reference.resourceId === 'original' ? destroyOriginal : destroyReplacement,
    }));
    const node = {
      id: 'placement',
      type: BoardNodeType.Doc,
      resourceId: 'original',
      x: 10,
      y: 10,
      width: 80,
      height: 60,
      zIndex: 0,
    };
    const attachRemoteApplier = jest.fn(
      (
          _apply: (batch: {
            ownerId: string;
            operations: readonly ReturnType<typeof createBoardNodeOTOperation>[];
            serverRevision: number;
          }) => void,
        ) =>
        () => {},
    );
    const editor = createBoardEditor({
      collaboration: { registerContributor: jest.fn(), submitLocal: jest.fn(), attachRemoteApplier },
      adapters: fixtureAdapters([{ type: BoardNodeType.Doc, mount }]),
      documentState: { nodes: [node] },
      viewport: { width: 100, height: 100, rasterScale: 1 },
      viewExtensions: [FixtureResourceView],
    });
    expect(mount).toHaveBeenCalledTimes(1);
    attachRemoteApplier.mock.calls[0]![0]({
      ownerId: 'board.nodes',
      serverRevision: 1,
      operations: [createBoardNodeOTOperation(node.id, { ...node, resourceId: 'replacement' }, node)],
    });
    expect(destroyOriginal).toHaveBeenCalledTimes(1);
    expect(mount).toHaveBeenCalledTimes(2);
    editor.destroy();
    expect(destroyReplacement).toHaveBeenCalledTimes(1);
  });

  it('reads the original adapter and borrowed platform once when mounting a nested Board', () => {
    const dispose = jest.fn();
    const selected = Object.assign(new NodePlatform(), { dispose });
    const instance = jest.fn(() => selected);
    const adapters = jest.fn(() => ({
      get platform(): never { throw new Error('disabled'); },
      get platformInstance() { return instance(); },
    }));
    const factory = createEmbeddedBoardViewFactory({
      configuration: () => ({ get adapters() { return adapters(); } }),
      resolve: () => ({ nodes: [] }),
    });
    const view = factory.mount({
      context: new HeadlessRenderContext(), ancestry: [], viewport: { width: 30, height: 30 },
      reference: { type: BoardNodeType.Board, resourceId: 'child' },
    });
    try {
      expect(adapters).toHaveBeenCalledTimes(1);
      expect(instance).toHaveBeenCalledTimes(1);
    } finally { view.destroy(); }
    expect(dispose).not.toHaveBeenCalled();
  });

  it('rejects cycles before invoking a resource factory', () => {
    const mount = jest.fn(() => ({ prepare: jest.fn(), destroy: jest.fn() }));
    const registry = new EmbeddedEditorViewRegistry([{ type: 'board', mount }]);
    const reference = { type: 'board', resourceId: 'b' };
    expect(() =>
      registry.mount({
        reference,
        ancestry: [reference],
        context: new HeadlessRenderContext(),
        viewport: { width: 100, height: 100 },
      }),
    ).toThrow(/Cyclic/);
    expect(mount).not.toHaveBeenCalled();
  });
});

const ReadViewport = defineQuery<void, BoardViewFrame>('test.board.viewFrame');
const lifecycleCalls: string[] = [];
const click = jest.fn();
@Injectable()
class SampleBoardView extends BoardView {
  public static readonly symbol = Symbol.for('SampleBoardView');
  #core!: SearCoreBoard;
  public constructor() {
    super(new PluginKey('SampleBoardView'));
  }
  public configure({ core }: { core: SearCoreBoard }): void {
    this.#core = core;
    lifecycleCalls.push('configure');
  }
  public registerQueries(queries: QueryRegistry): void {
    queries.register(ReadViewport, () => this.#core.readFrame());
  }
  public initializeView(): void {
    lifecycleCalls.push('initializeView');
  }
  public start(): void {
    lifecycleCalls.push('start');
  }
  public onResize(): void {
    lifecycleCalls.push('resize');
  }
  public onCommit(): void {
    lifecycleCalls.push('commit');
  }
  public onClick(): boolean {
    click();
    return false;
  }
  public destroyView(): void {
    lifecycleCalls.push('destroy');
  }
}

describe('Board presentation extensions', () => {
  it('keeps viewport and resource ancestry independent of host writes after assembly and resize', () => {
    const viewport = { width: 300, height: 200, rasterScale: 1 };
    const ancestry = [{ type: BoardNodeType.Doc, resourceId: 'parent' }];
    const mount = jest.fn(() => ({ prepare: jest.fn(), destroy: jest.fn() }));
    const editor = createBoardEditor({
      adapters: fixtureAdapters([{ type: BoardNodeType.Doc, mount }]),
      documentState: { nodes: [] },
      viewport,
      ancestry,
      viewExtensions: [SampleBoardView, FixtureResourceView],
    });
    const read = () => editor.queries.run(ReadViewport, undefined).viewport;
    try {
      viewport.width = 1;
      ancestry[0].resourceId = 'child';
      ancestry.push({ type: BoardNodeType.Doc, resourceId: 'extra' });
      expect(read()).toEqual({ width: 300, height: 200, rasterScale: 1 });
      const size = { width: 500, height: 360, rasterScale: 2 };
      editor.commands.run(ResizeBoardViewportCommand, size);
      size.height = 42;
      expect(read()).toEqual({ width: 500, height: 360, rasterScale: 2 });
      expect(() => editor.commands.run(ResizeBoardViewportCommand, { ...size, width: 0 })).toThrow(/viewport/);
      expect(read().width).toBe(500);
      editor.commands.run(AddBoardNodeCommand, {
        type: BoardNodeType.Doc, resourceId: 'child', x: 0, y: 250, width: 80, height: 50, zIndex: 0,
      });
      expect(mount).toHaveBeenCalledWith(expect.objectContaining({
        ancestry: [
          { type: BoardNodeType.Doc, resourceId: 'parent' },
          { type: BoardNodeType.Doc, resourceId: 'child' },
        ],
      }));
    } finally {
      editor.destroy();
    }
  });

  it('retains the surface across panning and invalidates it only when logical bounds change', () => {
    const paint = jest.spyOn(FixBoxNode.prototype, 'drawScene');
    const editor = createBoardEditor({
      adapters: fixtureAdapters([]),
      documentState: { nodes: [] },
      viewport: { width: 300, height: 200, rasterScale: 1 },
    });
    const surface = () => paint.mock.instances.at(-1);
    try {
      const original = surface();
      expect(original).toMatchObject({ nodeKey: 'board:surface', width: 300 });
      editor.commands.run(PanBoardCameraCommand, { x: 12, y: -20 });
      expect(surface()).toBe(original);
      editor.commands.run(ResizeBoardViewportCommand, { width: 300, height: 200, rasterScale: 2 });
      expect(surface()).toBe(original);
      editor.commands.run(ZoomBoardCameraCommand, { zoom: 2, anchor: { x: 0, y: 0 } });
      expect(surface()).not.toBe(original);
      expect(surface()).toMatchObject({ nodeKey: 'board:surface', width: 150, height: 100 });
    } finally {
      editor.destroy();
      paint.mockRestore();
    }
  });

  it('projects a retained background and dot lattice without acquiring a drawing surface', () => {
    const view = new BoardGridView();
    const camera = { x: -10, y: 5, zoom: 2 };
    const frame = { camera, viewport: { width: 320, height: 200, rasterScale: 1 } };
    const nodes = view.renderBackground(frame);
    expect(nodes[0]).toBeInstanceOf(FixBoxNode);
    expect(nodes[1]).toBeInstanceOf(DotGridNode);
    expect(nodes[1].positionRect).toMatchObject({ width: 160, height: 100 });
    expect(view.renderBackground(frame)).toBe(nodes);
    const next = view.renderBackground({ ...frame, camera: { ...camera, x: 2 } });
    expect(next[0]).toBe(nodes[0]);
    expect(next[1]).not.toBe(nodes[1]);
    expect(next[1].nodeKey).toBe(nodes[1].nodeKey);
  });

  it('selects the grid and third-party view independently, paints every frame and disposes input', () => {
    lifecycleCalls.length = 0;
    const context = new HeadlessRenderContext();
    const fill = jest.spyOn(context, 'setFillStyle');
    const dot = jest.spyOn(context, 'moveTo');
    let clickListener: ((event: EventWithOffset) => void) | undefined;
    const dispose = jest.fn();
    const inputs = jest.spyOn(context, 'addEventListener').mockImplementation((name, listener) => {
      if (name === 'click') clickListener = listener;
      return dispose;
    });
    const options = {
      documentState: { nodes: [] },
      viewport: { width: 100, height: 80, rasterScale: 1 },
      adapters: { platform: NodePlatform, createRenderContext: () => context },
    };
    const plain = createBoardEditor(options);
    expect(dot).not.toHaveBeenCalled();
    expect(plain.queries.has(ReadViewport)).toBe(false);
    plain.destroy();
    expect(dispose).toHaveBeenCalledTimes(2);
    const editor = createBoardEditor({ ...options, viewExtensions: [BoardGridView, SampleBoardView] });
    expect(lifecycleCalls).toEqual(['configure', 'initializeView', 'start']);
    expect(fill).toHaveBeenCalledWith('#bfc2c6');
    expect(dot).toHaveBeenCalled();
    const count = dot.mock.calls.length;
    editor.commands.run(PanBoardCameraCommand, { x: -41, y: 15 });
    editor.commands.run(ZoomBoardCameraCommand, { zoom: 2, anchor: { x: 50, y: 40 } });
    editor.commands.run(ResizeBoardViewportCommand, { width: 130, height: 90, rasterScale: 2 });
    expect(dot.mock.calls.length).toBeGreaterThan(count);
    expect(editor.queries.run(ReadViewport, undefined)).toMatchObject({
      camera: { zoom: 2 },
      viewport: { width: 130, height: 90, rasterScale: 2 },
    });
    expect(editor.queries.run(ReadBoardDocumentQuery, undefined)).toEqual({ nodes: [] });
    expect(lifecycleCalls).not.toContain('commit');
    editor.commands.run(AddBoardNodeCommand, {
      type: BoardNodeType.Doc,
      resourceId: 'outside-viewport',
      x: 2000,
      y: 2000,
      width: 50,
      height: 50,
      zIndex: 0,
    });
    expect(lifecycleCalls.filter((call) => call === 'commit')).toHaveLength(1);
    const preventDefault = jest.fn(),
      stopPropagation = jest.fn();
    clickListener?.({ offsetX: 8, offsetY: 8, preventDefault, stopPropagation });
    expect(click).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(stopPropagation).toHaveBeenCalledTimes(1);
    editor.destroy();
    editor.destroy();
    expect(dispose).toHaveBeenCalledTimes(inputs.mock.calls.length);
    expect(lifecycleCalls).toEqual(['configure', 'initializeView', 'start', 'resize', 'commit', 'destroy']);
  });
});

const RemoveDocView = defineCommand<'board', void, void>('test.board.removeDocView');

@Injectable()
class RemoveResourceView extends BoardView {
  public static readonly symbol = Symbol.for('RemoveResourceView');
  #registry!: ViewExtensionRegistry<SearCoreBoard, NodeProperties>;
  public constructor() {
    super(new PluginKey('RemoveResourceView'));
  }
  public configure({ container }: { container: Container }): void {
    this.#registry = container.resolve(ViewExtensionRegistry.symbol);
  }
  public registerCommands(commands: BoardCommandBus): void {
    commands.register(RemoveDocView, () => {
      const view = this.#registry.getAll().find((entry) => entry instanceof BoardDocView);
      if (view) this.#registry.unregister(view.key);
      commands.run(RenderBoardCommand, undefined);
    });
  }
}

describe('Board resource plugins', () => {
  it('independently selects Doc and Sheet resources, retains unsupported placements and releases removed views', () => {
    const docMount = jest.fn(() => ({ prepare: jest.fn(), destroy: docDestroy }));
    const sheetMount = jest.fn(() => ({ prepare: jest.fn(), destroy: sheetDestroy }));
    const docDestroy = jest.fn(),
      sheetDestroy = jest.fn();
    const mockDocOptions = { resolve: jest.fn(), adapters: jest.fn() };
    const mockSheetOptions = { resolve: jest.fn(), adapters: jest.fn() };
    const docFactory = jest
      .spyOn(embeddedFactories, 'createEmbeddedDocViewFactory')
      .mockReturnValue({ type: BoardNodeType.Doc, mount: docMount });
    const sheetFactory = jest
      .spyOn(embeddedFactories, 'createEmbeddedSheetViewFactory')
      .mockReturnValue({ type: BoardNodeType.Sheet, mount: sheetMount });
    const documentState = {
      nodes: [
        { id: 'doc', type: BoardNodeType.Doc, resourceId: 'd', x: 0, y: 0, width: 40, height: 40, zIndex: 0 },
        { id: 'sheet', type: BoardNodeType.Sheet, resourceId: 's', x: 50, y: 0, width: 40, height: 40, zIndex: 1 },
      ],
    };
    const configuration = {
      adapters: {
        platform: NodePlatform,
        createRenderContext: () => new HeadlessRenderContext(),
        registerEnvironment(container: Container) {
          container.registerBorrowedInstance(BoardDocView.optionsSymbol, mockDocOptions);
          container.registerBorrowedInstance(BoardSheetView.optionsSymbol, mockSheetOptions);
        },
      },
      documentState,
      viewport: { width: 100, height: 100, rasterScale: 1 },
    };
    try {
      const docOnly = createBoardEditor({ ...configuration, viewExtensions: [BoardDocView] });
      expect(docFactory).toHaveBeenCalledWith(mockDocOptions);
      expect(docMount).toHaveBeenCalledTimes(1);
      expect(sheetFactory).not.toHaveBeenCalled();
      expect(docOnly.queries.run(ReadBoardDocumentQuery, undefined)).toEqual(documentState);
      docOnly.destroy();
      expect(docDestroy).toHaveBeenCalledTimes(1);
      const sheetOnly = createBoardEditor({ ...configuration, viewExtensions: [BoardSheetView] });
      expect(sheetFactory).toHaveBeenCalledWith(mockSheetOptions);
      expect(sheetMount).toHaveBeenCalledTimes(1);
      expect(docMount).toHaveBeenCalledTimes(1);
      sheetOnly.destroy();
      expect(sheetDestroy).toHaveBeenCalledTimes(1);
      const both = createBoardEditor({
        ...configuration,
        viewExtensions: [BoardDocView, BoardSheetView, RemoveResourceView, BoardSelectionView],
      });
      expect(docMount).toHaveBeenCalledTimes(2);
      expect(sheetMount).toHaveBeenCalledTimes(2);
      both.commands.run(SetBoardSelectionCommand, ['doc', 'sheet']);
      both.commands.run(BeginBoardGestureCommand, { view: { x: 20, y: 20 }, targetId: 'doc' });
      both.commands.run(UpdateBoardGestureCommand, { view: { x: 25, y: 25 } });
      both.commands.run(RemoveDocView, undefined);
      expect(both.queries.run(ReadBoardSelectionQuery, undefined)).toEqual(['sheet']);
      both.commands.run(EndBoardGestureCommand, { view: { x: 25, y: 25 } });
      expect(both.queries.run(ReadBoardDocumentQuery, undefined)).toEqual(documentState);
      expect(docDestroy).toHaveBeenCalledTimes(2);
      expect(sheetDestroy).toHaveBeenCalledTimes(1);
      both.commands.run(ZoomBoardCameraCommand, { zoom: 1.5, anchor: { x: 0, y: 0 } });
      expect(docMount).toHaveBeenCalledTimes(2);
      expect(both.queries.run(ReadBoardDocumentQuery, undefined)).toEqual(documentState);
      both.destroy();
      expect(docDestroy).toHaveBeenCalledTimes(2);
      expect(sheetDestroy).toHaveBeenCalledTimes(2);
    } finally {
      docFactory.mockRestore();
      sheetFactory.mockRestore();
    }
  });
});

describe('Board placement interaction composition', () => {
  const doc = { id: 'd', type: BoardNodeType.Doc, resourceId: 'doc', x: 20, y: 30, width: 100, height: 80, zIndex: 0 };
  const sheet = { ...doc, id: 's', resourceId: 'sheet', x: 180, zIndex: 1 };
  function setup(views = [FixtureResourceView, BoardSelectionView], context = new HeadlessRenderContext()) {
    const render = jest.fn();
    let container!: Container;
    const adapters = fixtureAdapters([{ type: BoardNodeType.Doc, mount: () => ({ prepare: render, destroy: jest.fn() }) }]);
    const editor = createBoardEditor({
      adapters: {
        ...adapters,
        createRenderContext: () => context,
        registerEnvironment(value) {
          container = value;
          adapters.registerEnvironment(value);
        },
      },
      documentState: { nodes: [doc, sheet] },
      viewport: { width: 400, height: 400, rasterScale: 1 },
      viewExtensions: views,
    });
    return { editor, render, container };
  }

  it('BUG-1497 Escape releases a held pan before the space key goes up', () => {
    const { editor, container } = setup();
    try {
      const keys = container.resolve<ShortcutPlugin>(ShortcutPlugin.symbol);
      keys.dispatch({ key: ' ', code: 'Space' });
      editor.commands.run(HandleBoardPanGestureCommand, {
        phase: BoardPanGesturePhase.Begin, pointerId: 5, point: { x: 60, y: 70 },
      });
      expect(keys.dispatch({ key: 'Escape' })).toBe(true);
      expect(editor.observations.getSnapshot(BoardPanGestureObservation)).toEqual({ ready: false });
      expect(container.resolve<DragPlugin>(DragPlugin.symbol).owner).toBeUndefined();
    } finally { editor.destroy(); }
  });

  it.each(['BUG-1484', 'BUG-1498'])('%s does not commit a cancelled or below-threshold drag', id => {
    const { editor, container } = setup();
    try {
      const view = { x:40, y:40 };
      editor.commands.run(BeginBoardGestureCommand, { targetId:'d', view });
      if (id === 'BUG-1498') editor.commands.run(PanBoardCameraCommand, { x:0, y:112 });
      const point = id === 'BUG-1498' ? { x:41, y:40 } : { x:140, y:120 };
      editor.commands.run(UpdateBoardGestureCommand, { view:point });
      if (id === 'BUG-1484') container.resolve<ShortcutPlugin>(ShortcutPlugin.symbol).dispatch({ key:'Tab' });
      editor.commands.run(EndBoardGestureCommand, { view:point });
      expect(editor.queries.run(ReadBoardDocumentQuery, undefined).nodes[0]).toEqual(doc);
    } finally { editor.destroy(); }
  });

  it('ends a held pan through shortcuts without cancelling an unrelated surface or drag owner', () => {
    const first = setup();
    const second = setup();
    try {
      const keys = first.container.resolve<ShortcutPlugin>(ShortcutPlugin.symbol);
      const other = second.container.resolve<ShortcutPlugin>(ShortcutPlugin.symbol);
      const drag = first.container.resolve<DragPlugin>(DragPlugin.symbol);
      const state = () => first.editor.observations.getSnapshot(BoardPanGestureObservation);
      expect(keys.dispatch({ key: ' ', code: 'Space' })).toBe(true);
      first.editor.commands.run(HandleBoardPanGestureCommand, {
        phase: BoardPanGesturePhase.Begin, pointerId: 8, point: { x: 40, y: 40 },
      });
      other.dispatch({ key: '', release: 'blur' });
      expect(state()).toEqual({ ready: true, pointerId: 8 });
      expect(keys.dispatch({ key: 'a', release: 'keyup' })).toBe(false);
      expect(drag.owner).toBe(first.container.resolve<BoardPanPlugin>(BoardPanPlugin.symbol).key.key);
      const cancel = jest.fn();
      const release = drag.start({ owner: 'resource', onCancel: cancel });
      expect(state()).toEqual({ ready: true });
      keys.dispatch({ key: '', release: 'blur' });
      expect(state()).toEqual({ ready: false });
      expect(cancel).not.toHaveBeenCalled();
      expect(drag.owner).toBe('resource');
      release();
    } finally {
      first.editor.destroy();
      second.editor.destroy();
    }
  });

  it('moves a placement from local events when the host supplies no native capture', () => {
    const context = new HeadlessRenderContext();
    const inputs = jest.spyOn(context, 'addEventListener');
    const { editor, container } = setup(undefined, context);
    const drag = container.resolve<DragPlugin>(DragPlugin.symbol);
    const emit = (name: string, offsetX: number, offsetY: number) =>
      inputs.mock.calls.find(([kind]) => kind === name)![1]({
        offsetX, offsetY, button: 0, preventDefault: jest.fn(), stopPropagation: jest.fn(),
      } as EventWithOffset);
    try {
      expect(drag.supportsCapture).toBe(false);
      emit('mousedown', 40, 40);
      expect(drag.owner).toBeDefined();
      emit('mousemove', 80, 70);
      expect(editor.queries.run(ReadBoardDocumentQuery, undefined).nodes[0]).toMatchObject({ x: 20, y: 30 });
      emit('mouseup', 80, 70);
      expect(editor.queries.run(ReadBoardDocumentQuery, undefined).nodes[0]).toMatchObject({ x: 60, y: 60 });
      expect(drag.owner).toBeUndefined();
    } finally {
      editor.destroy();
    }
  });

  it('arbitrates placement, corner and pan cursors on stationary and captured pointers', () => {
    const context = new HeadlessRenderContext();
    const inputs = jest.spyOn(context, 'addEventListener');
    const { editor, container } = setup(undefined, context);
    const cursor = container.resolve<CursorPlugin>(CursorPlugin.symbol);
    const engine = container.resolve<CursorEngine>(CursorEngine.symbol);
    const apply = jest.spyOn(engine, 'apply');
    const unmount = jest.spyOn(engine, 'unmount');
    const move = inputs.mock.calls.find(([name]) => name === 'mousemove')![1];
    const leave = inputs.mock.calls.find(([name]) => name === 'mouseleave')![1];
    try {
      expect(() => cursor.register({ key: 'late', priority: 1, test: () => true, token: CursorToken.Copy }))
        .toThrow(/command/);
      move({ offsetX: 21, offsetY: 31 } as EventWithOffset);
      expect(apply).toHaveBeenLastCalledWith(CursorToken.Move);
      editor.commands.run(SetBoardSelectionCommand, ['d']);
      expect(apply).toHaveBeenLastCalledWith(CursorToken.DiagonalResizeNWSE);
      editor.commands.run(PanBoardCameraCommand, { x: 300, y: 0 });
      expect(apply).toHaveBeenLastCalledWith(CursorToken.Default);
      editor.commands.run(PanBoardCameraCommand, { x: -300, y: 0 });
      expect(apply).toHaveBeenLastCalledWith(CursorToken.DiagonalResizeNWSE);
      editor.commands.run(HandleBoardPanGestureCommand, { phase: BoardPanGesturePhase.Ready });
      expect(apply).toHaveBeenLastCalledWith(CursorToken.Grab);
      editor.commands.run(HandleBoardPanGestureCommand, {
        phase: BoardPanGesturePhase.Begin, pointerId: 1, point: { x: 20, y: 30 },
      });
      leave({} as EventWithOffset);
      expect(apply).toHaveBeenLastCalledWith(CursorToken.Grabbing);
      editor.commands.run(HandleBoardPanGestureCommand, { phase: BoardPanGesturePhase.Cancel, pointerId: 1 });
      expect(apply).toHaveBeenLastCalledWith(CursorToken.Default);
      editor.commands.run(HandleBoardPanGestureCommand, { phase: BoardPanGesturePhase.Idle });
      move({ offsetX: 120, offsetY: 30 } as EventWithOffset);
      expect(apply).toHaveBeenLastCalledWith(CursorToken.DiagonalResizeNESW);
      editor.commands.run(BeginBoardGestureCommand, { view: { x: 120, y: 30 }, corner: BoardResizeCorner.TopRight });
      leave({} as EventWithOffset);
      expect(apply).toHaveBeenLastCalledWith(CursorToken.DiagonalResizeNESW);
      editor.commands.run(CancelBoardGestureCommand, undefined);
      expect(apply).toHaveBeenLastCalledWith(CursorToken.Default);
    } finally {
      editor.destroy();
    }
    expect(unmount).toHaveBeenCalledTimes(1);
  });

  it('keeps marquee, selection and controls out of the spatial hit tree', () => {
    const spy = jest.spyOn(BoardSelectionView.prototype, 'renderOverlay');
    const { editor } = setup();
    try {
      editor.commands.run(SetBoardSelectionCommand, ['d', 's']);
      const nodes = spy.mock.results.at(-1)!.value;
      expect(nodes[0]).toBeInstanceOf(RectOutlineNode);
      expect(nodes.slice(1).every((node: RenderNode<NodeProperties>) => node instanceof CircleNode)).toBe(true);
      expect(nodes).toHaveLength(5);
      expect(nodes.every((node: RenderNode<NodeProperties>) => node.properties.skipHit && !node.parentKey)).toBe(true);
      editor.commands.run(BeginBoardGestureCommand, { view: { x: 350, y: 310 } });
      editor.commands.run(UpdateBoardGestureCommand, { view: { x: 365, y: 330 } });
      expect(spy.mock.results.at(-1)!.value).toEqual([expect.any(FixBoxNode)]);
    } finally {
      editor.destroy();
      spy.mockRestore();
    }
  });

  it('retains visible selection controls independently of unrelated placement and camera changes', () => {
    const spy = jest.spyOn(BoardSelectionView.prototype, 'renderOverlay');
    const { editor } = setup();
    const scene = (): readonly RenderNode<NodeProperties>[] => spy.mock.results.at(-1)!.value;
    try {
      editor.commands.run(SetBoardSelectionCommand, ['d', 's']);
      const initial = scene();
      editor.commands.run(PanBoardCameraCommand, { x: 8, y: 10 });
      expect(scene()).toBe(initial);
      editor.commands.run(UpdateBoardNodeCommand, { id: 'd', geometry: { width: 90 } });
      const changed = scene();
      expect(changed[0]).not.toBe(initial[0]);
      for (let i = 1; i < 5; i++) expect(changed[i]).toBe(initial[i]);
      editor.commands.run(UpdateBoardNodeCommand, { id: 's', geometry: { width: 110 } });
      expect(scene()[1]).toBe(changed[1]);
      expect(scene()[2]).not.toBe(changed[2]);
      editor.commands.run(ZoomBoardCameraCommand, { zoom: 2, anchor: { x: 0, y: 0 } });
      expect(scene()[1]).not.toBe(changed[1]);
      expect(scene()[1].width).toBe(6);
      const selected = scene();
      editor.commands.run(SetBoardSelectionCommand, []);
      expect(scene()).toHaveLength(0);
      editor.commands.run(SetBoardSelectionCommand, ['d', 's']);
      expect(scene()[1]).not.toBe(selected[1]);
      editor.commands.run(BeginBoardGestureCommand, { view: { x: 340, y: 310 } });
      editor.commands.run(UpdateBoardGestureCommand, { view: { x: 370, y: 350 } });
      const marquee = scene();
      expect(marquee).toEqual([expect.any(FixBoxNode)]);
      editor.commands.run(RenderBoardCommand, undefined);
      expect(scene()).toBe(marquee);
    } finally {
      editor.destroy();
      spy.mockRestore();
    }
  });

  it('paints outlines only for multiple selected placements using their current projected bounds', () => {
    const context = new HeadlessRenderContext();
    const rect = jest.spyOn(context, 'rect');
    const strokeStyle = jest.spyOn(context, 'setStrokeStyle');
    const lineWidth = jest.spyOn(context, 'setLineWidth');
    const stroke = jest.spyOn(context, 'stroke');
    const { editor } = setup(undefined, context);
    const clearPaint = () => {
      rect.mockClear();
      strokeStyle.mockClear();
      lineWidth.mockClear();
      stroke.mockClear();
    };
    clearPaint();
    editor.commands.run(SetBoardSelectionCommand, ['d']);
    expect(strokeStyle).not.toHaveBeenCalledWith('#3267fa');
    expect(stroke).toHaveBeenCalledTimes(4);
    clearPaint();
    editor.commands.run(SetBoardSelectionCommand, ['d', 's']);
    expect(strokeStyle).toHaveBeenCalledWith('#3267fa');
    expect(rect.mock.calls.slice(-3)).toEqual([
      [20, 30, 100, 80],
      [180, 30, 100, 80],
      [20, 30, 260, 80],
    ]);
    expect(stroke).toHaveBeenCalledTimes(5);
    clearPaint();
    editor.commands.run(ZoomBoardCameraCommand, { zoom: 2, anchor: { x: 0, y: 0 } });
    expect(lineWidth).toHaveBeenLastCalledWith(0.5);
    editor.commands.run(BeginBoardGestureCommand, { view: { x: 80, y: 80 }, targetId: 'd' });
    clearPaint();
    editor.commands.run(UpdateBoardGestureCommand, { view: { x: 100, y: 120 } });
    expect(rect.mock.calls.slice(-3)).toEqual([
      [30, 50, 100, 80],
      [190, 50, 100, 80],
      [30, 50, 260, 80],
    ]);
    expect(editor.queries.run(ReadBoardDocumentQuery, undefined)).toEqual({ nodes: [doc, sheet] });
    editor.commands.run(CancelBoardGestureCommand, undefined);
    clearPaint();
    editor.commands.run(SetBoardSelectionCommand, ['s']);
    expect(strokeStyle).not.toHaveBeenCalledWith('#3267fa');
    expect(stroke).toHaveBeenCalledTimes(4);
    clearPaint();
    editor.commands.run(SetBoardSelectionCommand, []);
    expect(stroke).not.toHaveBeenCalled();
    editor.destroy();
  });

  it('previews selected placements and commits the entire move in one reversible operation batch', () => {
    const { editor, render } = setup();
    const changes = jest.fn(),
      selection = jest.fn();
    editor.observations.subscribe(BoardChangesObservation, changes);
    editor.observations.subscribe(BoardSelectionObservation, selection);
    editor.commands.run(SetBoardSelectionCommand, ['d', 's', 'd', 'missing']);
    expect(selection).toHaveBeenLastCalledWith(['d', 's']);
    const selected = editor.queries.run(ReadBoardSelectionQuery, undefined) as string[];
    selected.pop();
    expect(editor.queries.run(ReadBoardSelectionQuery, undefined)).toEqual(['d', 's']);
    editor.commands.run(BeginBoardGestureCommand, { view: { x: 40, y: 40 }, targetId: 'd' });
    editor.commands.run(UpdateBoardGestureCommand, { view: { x: 80, y: 70 } });
    expect(changes).not.toHaveBeenCalled();
    expect(editor.queries.run(ReadBoardDocumentQuery, undefined)).toEqual({ nodes: [doc, sheet] });
    expect(render).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ x: 60, y: 60, width: 100, height: 80 }),
    );
    editor.commands.run(EndBoardGestureCommand, { view: { x: 80, y: 70 } });
    expect(changes).toHaveBeenCalledTimes(1);
    expect(changes.mock.calls[0]![0].operations).toHaveLength(2);
    expect(editor.queries.run(ReadBoardDocumentQuery, undefined).nodes).toMatchObject([
      { x: 60, y: 60 },
      { x: 220, y: 60 },
    ]);
    editor.destroy();
  });

  it('cancels resize previews, handles signed camera coordinates and prunes deleted nodes', () => {
    const { editor } = setup();
    editor.commands.run(SetBoardSelectionCommand, ['d']);
    editor.commands.run(ZoomBoardCameraCommand, { zoom: 2, anchor: { x: 0, y: 0 } });
    editor.commands.run(BeginBoardGestureCommand, { view: { x: 240, y: 220 }, corner: BoardResizeCorner.BottomRight });
    editor.commands.run(UpdateBoardGestureCommand, { view: { x: 280, y: 260 } });
    editor.commands.run(CancelBoardGestureCommand, undefined);
    expect(editor.queries.run(ReadBoardDocumentQuery, undefined)).toEqual({ nodes: [doc, sheet] });
    editor.commands.run(BeginBoardGestureCommand, { view: { x: 240, y: 220 }, corner: BoardResizeCorner.BottomRight });
    editor.commands.run(EndBoardGestureCommand, { view: { x: 280, y: 260 } });
    expect(editor.queries.run(ReadBoardDocumentQuery, undefined).nodes[0]).toMatchObject({ width: 120, height: 100 });
    editor.commands.run(BeginBoardGestureCommand, { view: { x: 40, y: 60 }, targetId: 'd' });
    editor.commands.run(UpdateBoardGestureCommand, { view: { x: 80, y: 100 } });
    editor.commands.run(RemoveBoardNodeCommand, 'd');
    editor.commands.run(EndBoardGestureCommand, { view: { x: 80, y: 100 } });
    expect(editor.queries.run(ReadBoardSelectionQuery, undefined)).toEqual([]);
    expect(editor.queries.run(ReadBoardDocumentQuery, undefined)).toEqual({ nodes: [sheet] });
    editor.destroy();
  });

  it('rejects retained lifecycle calls before clearing an active Board gesture', () => {
    const { editor, container } = setup();
    try {
      const view = container.resolve<BoardSelectionView>(BoardSelectionView.symbol);
      const start = { x: 40, y: 40 },
        end = { x: 80, y: 70 };
      editor.commands.run(BeginBoardGestureCommand, { view: start, targetId: 'd' });
      editor.commands.run(UpdateBoardGestureCommand, { view: end });
      expect(view.projectPlacement(doc)).toMatchObject({ x: 60, y: 60 });
      expect(() => view.onCommit()).toThrow('Board views require a command');
      expect(() => view.destroyView()).toThrow('Board views require a command');
      expect(view.projectPlacement(doc)).toMatchObject({ x: 60, y: 60 });
      editor.commands.run(EndBoardGestureCommand, { view: end });
      expect(editor.queries.run(ReadBoardDocumentQuery, undefined).nodes[0]).toMatchObject({ x: 60, y: 60 });
    } finally {
      editor.destroy();
    }
  });

  it('does not register selection in a composition that omits the optional view', () => {
    const { editor } = setup([FixtureResourceView]);
    expect(editor.queries.has(ReadBoardSelectionQuery)).toBe(false);
    editor.destroy();
  });
});
