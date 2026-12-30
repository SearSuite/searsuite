import { type BoardCommandBus } from '@searsuite/sear-assembly-commands';
import { type SearCoreBoard } from '@searsuite/sear-assembly-core';
import { PluginKey, PresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import { HeadlessRenderContext, type EventWithOffset } from '@searsuite/sear-render-context';
import { PointerPlugin } from '@searsuite/sear-render-cursor';
import { ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';
import { type NodeProperties } from '@searsuite/sear-render-node';
import {
  BoardView, type BoardViewImplementation, type BoardViewSetupContext,
  BoardSelectionView, BoardSelectionObservation, createBoardEditor,
  ReadBoardSelectionQuery, SetBoardSelectionCommand, RenderBoardCommand,
} from '../src';

const viewport = { width: 320, height: 180, rasterScale: 1 };

function mountViews(...viewExtensions: BoardViewImplementation[]) {
  return createBoardEditor({
    adapters: { platform: NodePlatform, createRenderContext: () => new HeadlessRenderContext() },
    documentState: { nodes: [] }, viewport, viewExtensions,
  });
}

const phases = ['configure', 'commands', 'queries', 'observations', 'session', 'capabilities', 'initialize', 'start'];

test.each(phases)('removing a later view during %s skips its remaining hooks and releases its commands', (phase) => {
  const trace: string[] = [];
  const key = new PluginKey('removed-view');
  const probe = defineCommand<'board', void, void>('test.removedView.probe');
  const remove = defineCommand<'board', void, void>('test.removedView.remove');

  @Injectable()
  class RemoveView extends BoardView {
    public static readonly symbol = Symbol('remove-view');
    readonly #views: ViewExtensionRegistry<SearCoreBoard, NodeProperties>;
    public constructor(@Inject(ViewExtensionRegistry.symbol) views: ViewExtensionRegistry<SearCoreBoard, NodeProperties>) {
      super(new PluginKey('remove-view'));
      this.#views = views;
    }
    #remove(current: string) { if (phase === current) this.#views.unregister(key); }
    public configure() { this.#remove('configure'); }
    public registerCommands(commands: BoardCommandBus) {
      commands.register(remove, () => this.#views.unregister(key));
      this.#remove('commands');
    }
    public registerQueries() { this.#remove('queries'); }
    public registerObservations() { this.#remove('observations'); }
    public registerSessionState() { this.#remove('session'); }
    public registerCapabilities() { this.#remove('capabilities'); }
    public initialize({ runtime }: BoardViewSetupContext) {
      if (phase === 'initialize') runtime.commands.run(remove, undefined);
    }
    public start() { this.#remove('start'); }
  }

  @Injectable()
  class RemovedView extends BoardView {
    public static readonly symbol = Symbol('removed-view');
    public constructor() { super(key); }
    public configure() { trace.push('configure'); }
    public registerCommands(commands: BoardCommandBus) {
      trace.push('commands');
      commands.register(probe, () => {});
    }
    public registerQueries() { trace.push('queries'); }
    public registerObservations() { trace.push('observations'); }
    public registerSessionState() { trace.push('session'); }
    public registerCapabilities() { trace.push('capabilities'); }
    public initialize() { trace.push('initialize'); }
    public start() { trace.push('start'); }
    public destroyView() { trace.push('destroy'); }
  }

  const editor = mountViews(RemoveView, RemovedView);
  try {
    expect(editor.commands.has(probe)).toBe(false);
  } finally {
    editor.destroy();
  }
  expect(trace).toEqual([...phases.slice(0, phases.indexOf(phase)), 'destroy']);
});

test('self-removal also releases registrations made later in the same hook', () => {
  const late = defineCommand<'board', void, void>('test.removedView.late');
  const destroy = jest.fn();
  @Injectable()
  class SelfRemovingView extends BoardView {
    public static readonly symbol = Symbol('self-removing');
    readonly #views: ViewExtensionRegistry<SearCoreBoard, NodeProperties>;
    public constructor(@Inject(ViewExtensionRegistry.symbol) views: ViewExtensionRegistry<SearCoreBoard, NodeProperties>) {
      super(new PluginKey('self-removing'));
      this.#views = views;
    }
    public registerCommands(commands: BoardCommandBus) {
      this.#views.unregister(this.key);
      commands.register(late, () => {});
    }
    public destroyView() { destroy(); }
  }
  const editor = mountViews(SelfRemovingView);
  try {
    expect(editor.commands.has(late)).toBe(false);
  } finally {
    editor.destroy();
  }
  expect(destroy).toHaveBeenCalledTimes(1);
});

test('a duplicate key releases the rejected instance before rolling back the registered one', () => {
  const trace: string[] = [];
  const key = new PluginKey('same-key');
  @Injectable()
  class First extends BoardView {
    public static readonly symbol = Symbol('first');
    public constructor() { super(key); }
    public destroyView() { trace.push('first'); }
  }
  @Injectable()
  class Second extends BoardView {
    public static readonly symbol = Symbol('second');
    public constructor() { super(key); }
    public destroyView() { trace.push('second'); }
  }
  expect(() => mountViews(First, Second)).toThrow(/already registered/);
  expect(trace).toEqual(['second', 'first']);
});

test('a duplicate registration of one instance leaves its cleanup to the registry', () => {
  const destroy = jest.fn();
  @Injectable()
  class AlreadyRegistered extends BoardView {
    public static readonly symbol = Symbol('already-registered');
    public constructor(@Inject(ViewExtensionRegistry.symbol) views: ViewExtensionRegistry<SearCoreBoard, NodeProperties>) {
      super(new PluginKey('already-registered'));
      views.register(this);
    }
    public destroyView() { destroy(); }
  }
  expect(() => mountViews(AlreadyRegistered)).toThrow(/already registered/);
  expect(destroy).toHaveBeenCalledTimes(1);
});

test('a failed constructor releases a view already resolved as its dependency', () => {
  const destroy = jest.fn();
  @Injectable()
  class Dependency extends BoardView {
    public static readonly symbol = Symbol('dependency');
    public constructor() { super(new PluginKey('dependency')); }
    public destroyView() { destroy(); }
  }
  @Injectable()
  class FailingView extends BoardView {
    public static readonly symbol = Symbol('failing-view');
    public constructor(@Inject(Dependency.symbol) dependency: Dependency) {
      super(new PluginKey('failing-view'));
      throw new Error(`Failed after resolving ${dependency.key.key}`);
    }
  }
  expect(() => mountViews(FailingView, Dependency)).toThrow('Failed after resolving dependency');
  expect(destroy).toHaveBeenCalledTimes(1);
  destroy.mockClear();
  @Injectable()
  class FailingPresentation extends PresentationPlugin {
    public static readonly symbol = Symbol('failing-presentation');
    public constructor(@Inject(Dependency.symbol) dependency: Dependency) { super(dependency.key); }
    protected onInitialize(): void { throw new Error('Presentation setup failed'); }
  }
  expect(() => createBoardEditor({
    adapters: { platform: NodePlatform, createRenderContext: () => new HeadlessRenderContext() },
    documentState: { nodes: [] }, viewport, viewExtensions: [Dependency], presentationPlugins: [FailingPresentation],
  })).toThrow('Presentation setup failed');
  expect(destroy).toHaveBeenCalledTimes(1);
});

test.each(['initialize', 'start'])('routes pointer contributions registered during %s and detaches the input', (phase) => {
  const click = jest.fn(() => true);
  const context = new HeadlessRenderContext();
  let listener: ((event: EventWithOffset) => void) | undefined;
  jest.spyOn(context, 'addEventListener').mockImplementation((name, receive) => {
    if (name === 'click') listener = receive;
    return () => { if (name === 'click') listener = undefined; };
  });

  @Injectable()
  class LateInput extends BoardView {
    public static readonly symbol = Symbol('late-input');
    readonly #pointer: PointerPlugin;
    #off?: () => void;
    public constructor(@Inject(PointerPlugin.symbol) pointer: PointerPlugin) {
      super(new PluginKey('late-input'));
      this.#pointer = pointer;
    }
    public initialize() { if (phase === 'initialize') this.#install(); }
    public start() { if (phase === 'start') this.#install(); }
    #install() {
      this.#off = this.#pointer.registerInput({ key: this.key.key, priority: 10, kind: 'click', handle: click });
    }
    public destroyView() { this.#off?.(); }
  }

  const editor = createBoardEditor({
    adapters: { platform: NodePlatform, createRenderContext: () => context },
    documentState: { nodes: [] }, viewport, viewExtensions: [LateInput],
  });
  try {
    expect(listener).toBeDefined();
    listener?.({ offsetX: 9, offsetY: 7, preventDefault() {}, stopPropagation() {} });
    expect(click).toHaveBeenCalledTimes(1);
    expect(click.mock.calls[0]).toContainEqual(expect.objectContaining({ position: { x: 9, y: 7 } }));
  } finally {
    editor.destroy();
  }
  expect(listener).toBeUndefined();
});

test('removing the selection view detaches its command, query and observation while the board stays live', () => {
  const remove = defineCommand<'board', void, void>('test.removeSelection');
  const released = jest.spyOn(BoardSelectionView.prototype, 'destroyView');
  @Injectable()
  class RemoveSelection extends BoardView {
    public static readonly symbol = Symbol('remove-selection');
    readonly #views: ViewExtensionRegistry<SearCoreBoard, NodeProperties>;
    public constructor(@Inject(ViewExtensionRegistry.symbol) views: ViewExtensionRegistry<SearCoreBoard, NodeProperties>) {
      super(new PluginKey('remove-selection'));
      this.#views = views;
    }
    public registerCommands(commands: BoardCommandBus) {
      commands.register(remove, () => {
        const view = this.#views.getAll().find((entry) => entry instanceof BoardSelectionView);
        if (view) this.#views.unregister(view.key);
      });
    }
  }

  const editor = createBoardEditor({
    adapters: { platform: NodePlatform, createRenderContext: () => new HeadlessRenderContext() },
    documentState: { nodes: [] }, viewport, viewExtensions: [BoardSelectionView, RemoveSelection],
  });
  try {
    const stop = editor.observations.subscribe(BoardSelectionObservation, jest.fn());
    expect(editor.commands.has(SetBoardSelectionCommand)).toBe(true);
    expect(editor.queries.run(ReadBoardSelectionQuery, undefined)).toEqual([]);
    editor.commands.run(remove, undefined);
    expect(editor.commands.has(SetBoardSelectionCommand)).toBe(false);
    expect(() => editor.commands.run(SetBoardSelectionCommand, [])).toThrow(/no command/);
    expect(() => editor.queries.run(ReadBoardSelectionQuery, undefined)).toThrow(/no query/);
    expect(() => editor.observations.getSnapshot(BoardSelectionObservation)).toThrow(/not registered/);
    stop();
    editor.commands.run(remove, undefined);
    editor.commands.run(RenderBoardCommand, undefined);
  } finally {
    editor.destroy();
    expect(released).toHaveBeenCalledTimes(1);
    released.mockRestore();
  }
});
