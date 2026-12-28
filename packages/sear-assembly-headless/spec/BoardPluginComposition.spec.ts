import { createHeadlessBoardEditor } from '../src';
import {
  BoardPlugin,
  type BoardPluginRuntimeContext,
  BoardNodesPlugin,
  CaptureBoardSessionStateCommand,
  BoardDocumentObservation,
  ReadBoardDocumentQuery,
} from '@searsuite/sear-assembly-board';
import { defineQuery, type BoardCommandBus, type QueryRegistry } from '@searsuite/sear-assembly-commands';
import {
  PluginKey,
  defineSessionState,
  SessionStateRestorePhase,
  type SessionStateRegistry,
} from '@searsuite/sear-assembly-plugin';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { defineStateObservation, type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { createTransaction, type Transaction } from '@searsuite/sear-domain-transaction';
import { createAddBoardNodeOTOperation, type OTOperation } from '@searsuite/sear-domain-ot';
import { BoardNodeType } from '@searsuite/sear-domain-board';

const Increment = defineCommand<'board', void, void>('test.board.increment');
const Fail = defineCommand<'board', void, void>('test.board.fail');
const Read = defineQuery<void, { count: number }>('test.board.counter');
const Observe = defineStateObservation<{ count: number }>('test.board.counter');
const Session = defineSessionState<number>('test.board.session');
const node = { id: 'doc', type: BoardNodeType.Doc, resourceId: 'doc', x: 0, y: 0, width: 50, height: 50, zIndex: 0 };
const lifecycles: string[] = [];
let retained: CounterPlugin;

@Injectable()
class CounterPlugin extends BoardPlugin<{ count: number }> {
  public static readonly symbol = Symbol.for('test.board.counter');
  #runtime!: BoardPluginRuntimeContext['runtime'];
  #session = 7;
  public constructor(@Inject(BoardNodesPlugin.symbol) private readonly nodes: BoardNodesPlugin) {
    super({ key: new PluginKey('BoardCounter'), state: { count: 0 } });
    retained = this;
  }
  public configure({ runtime }: BoardPluginRuntimeContext): void {
    this.#runtime = runtime;
    lifecycles.push('configure');
  }
  public initialize(): void {
    lifecycles.push('initialize');
  }
  public start(): void {
    lifecycles.push('start');
  }
  public onEditorDestroy(): void {
    lifecycles.push('destroy');
  }
  public registerCommands(commands: BoardCommandBus): void {
    commands.register(Increment, () =>
      this.#runtime.commit(createTransaction(this.key, [{ p: [], action: 'custom', increment: 1 }])),
    );
    commands.register(Fail, () =>
      this.#runtime.commit([
        createTransaction(this.key, [{ p: [], action: 'custom', increment: 1 }]),
        createTransaction(this.nodes.key, [createAddBoardNodeOTOperation(node)]),
      ]),
    );
  }
  public registerQueries(queries: QueryRegistry): void {
    queries.register(Read, () => this.getState());
  }
  public registerObservations(observations: ObservationRegistry): void {
    observations.register(Observe, {
      getSnapshot: () => this.getState(),
      subscribe: (listener) => this.#runtime.subscribeOwner(this.key, () => listener(this.getState())),
    });
  }
  public registerSessionState(registry: SessionStateRegistry): void {
    registry.register(Session, {
      restorePhase: SessionStateRestorePhase.BeforeInitialize,
      capture: () => this.#session,
      restore: (state) => {
        this.#session = state;
      },
    });
  }
  public apply(state: { count: number }, transaction: Transaction<OTOperation>) {
    if (transaction.pluginKey.key !== this.key.key) return null;
    for (const operation of transaction.operations) {
      if ('increment' in operation && typeof operation.increment === 'number') state.count += operation.increment;
    }
    return state;
  }
  public mutateOutsideCommand(): void {
    this.#runtime.commit(createTransaction(this.key, [{ p: [], action: 'custom', increment: 1 }]));
  }
}

describe('Board business plugin composition', () => {
  it('instantiates independent DI owners, protects committed state and preserves atomic commits', () => {
    lifecycles.length = 0;
    const editor = createHeadlessBoardEditor({
      documentState: { nodes: [node] },
      plugins: [CounterPlugin],
      sessionState: { [Session.id]: 42 },
    });
    const owner = retained;
    expect(lifecycles).toEqual(['configure', 'initialize', 'start']);
    const counter = jest.fn(),
      document = jest.fn();
    editor.observations.subscribe(Observe, counter);
    editor.observations.subscribe(BoardDocumentObservation, document);
    expect(editor.commands.run(CaptureBoardSessionStateCommand, undefined).result).toEqual({ [Session.id]: 42 });
    expect(() => owner.mutateOutsideCommand()).toThrow(/require a command/);
    expect(() => owner.setState({ count: 100 })).toThrow(/command transaction/);
    expect(Object.isFrozen(owner.getState())).toBe(true);
    editor.commands.run(Increment, undefined);
    expect(editor.queries.run(Read, undefined)).toEqual({ count: 1 });
    expect(counter).toHaveBeenCalledTimes(2);
    expect(document).toHaveBeenCalledTimes(1);
    expect(() => editor.commands.run(Fail, undefined)).toThrow(/Duplicate/);
    expect(counter).toHaveBeenCalledTimes(2);
    expect(editor.queries.run(Read, undefined)).toEqual({ count: 1 });
    expect(editor.queries.run(ReadBoardDocumentQuery, undefined)).toEqual({ nodes: [node] });
    const other = createHeadlessBoardEditor({ documentState: { nodes: [] }, plugins: [CounterPlugin] });
    expect(other.queries.run(Read, undefined)).toEqual({ count: 0 });
    expect(owner).not.toBe(retained);
    editor.destroy();
    editor.destroy();
    other.destroy();
    expect(lifecycles.filter((entry) => entry === 'destroy')).toHaveLength(2);
  });

  it('rejects duplicate registrations and leaves optional commands absent from an unextended runtime', () => {
    expect(() =>
      createHeadlessBoardEditor({ documentState: { nodes: [] }, plugins: [CounterPlugin, CounterPlugin] }),
    ).toThrow(/Duplicate Board plugin/);
    const editor = createHeadlessBoardEditor({ documentState: { nodes: [] } });
    expect(editor.commands.has(Increment)).toBe(false);
    editor.destroy();
  });
});

it('keeps Board key-based subscriptions when a custom operation also carries an action string', () => {
  const reduced = jest.fn();
  @Injectable()
  class LegacyObserver extends BoardPlugin<number> {
    public static readonly symbol = Symbol.for('test.board.legacy-observer');
    public override readonly interestedIn = ['increment'];
    public constructor() {
      super({ key: new PluginKey('LegacyObserver'), state: 0 });
    }
    public apply(state: number) {
      reduced();
      return state + 1;
    }
  }
  const editor = createHeadlessBoardEditor({ documentState: { nodes: [] }, plugins: [CounterPlugin, LegacyObserver] });
  editor.commands.run(Increment, undefined);
  expect(reduced).toHaveBeenCalledTimes(1);
  editor.destroy();
});

it('isolates a failing Board commit hook even if the platform diagnostic handler also fails', () => {
  const warning = jest.spyOn(console, 'warn').mockImplementation(() => {
    throw new Error('diagnostics failed');
  });
  @Injectable()
  class BrokenListener extends BoardPlugin<number> {
    public static readonly symbol = Symbol.for('test.board.failed-listener');
    public override readonly interestedIn = ['increment'];
    public constructor() {
      super({ key: new PluginKey('BrokenListener'), state: 0 });
    }
    public apply(state: number) {
      return state + 1;
    }
    public override onTransactionCommitted(): void {
      throw new Error('listener failed');
    }
  }
  const editor = createHeadlessBoardEditor({ documentState: { nodes: [] }, plugins: [CounterPlugin, BrokenListener] });
  try {
    editor.commands.run(Increment, undefined);
    expect(editor.queries.run(Read, undefined)).toEqual({ count: 1 });
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('Board commit'), expect.any(Error));
  } finally {
    warning.mockRestore();
    editor.destroy();
  }
});
