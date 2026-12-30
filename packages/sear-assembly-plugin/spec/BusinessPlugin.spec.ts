import { Container, Injectable, Scope } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { MatrixOTActionName, MatrixTransactionOT } from '@searsuite/sear-domain-ot';
import { createTransaction, TRANSACTION_ORIGIN_META_KEY, TransactionOrigin } from '@searsuite/sear-domain-transaction';
import {
  CollaborationPlugin,
  EditorLifecycleStack,
  HistoryPlugin,
  Plugin,
  PluginKey,
  PluginManager,
  businessPluginLifecycle,
  isInsideCommandExecution,
  registerPluginServices,
  registerPluginContributions,
  runInsideCommandExecution,
  type EditorCollaborationChannel,
} from '../src';

@Injectable()
class Cells extends Plugin<null> {
  public static readonly symbol = Symbol('Cells');
  public override readonly transactionOT = {
    ownerId: 'test.cells',
    collaborative: true,
    definition: MatrixTransactionOT,
  };
  public constructor() {
    super({ key: new PluginKey('Cells'), state: null });
  }
  public apply(): null { return null; }
  public registerState() { return { key: this.key, state: null }; }
}

test('contribution phases recheck mounted owners before every registration', () => {
  const calls: string[] = [];
  const removed = { registerCommands: jest.fn(), registerQueries: jest.fn() };
  const first = {
    registerCommands(): void {
      calls.push('first command');
      active.delete(removed);
      active.delete(first);
    },
    registerQueries: jest.fn(),
  };
  const last = {
    registerCommands() { calls.push('last command'); },
    registerQueries() { calls.push('last query'); },
  };
  const owners = [first, removed, last];
  const active = new Set(owners);
  registerPluginContributions(owners, { commands: {}, queries: {} }, { isActive: (owner) => active.has(owner) });
  expect(calls).toEqual(['first command', 'last command', 'last query']);
  expect(first.registerQueries).not.toHaveBeenCalled();
  expect(removed.registerCommands).not.toHaveBeenCalled();
  expect(removed.registerQueries).not.toHaveBeenCalled();
});

test('business owners see all service tokens, share registration phases and release after failed start', () => {
  const order: string[] = [];
  @Injectable()
  class Owner {
    public static readonly symbol = Symbol('Owner');
    public static registerServices({ container }: { container: Container }): void {
      expect(container.hasBinding(Cells.symbol)).toBe(true);
      order.push('services');
    }
    public registerCommands(): void { order.push('commands'); }
    public registerQueries(): void { order.push('queries'); }
    public registerObservations(): void { order.push('observations'); }
    public registerSessionState(): void { order.push('session'); }
    public registerCapabilities(): void { order.push('extensions'); }
    public initialize(): void { order.push('initialize'); }
    public start(): void { order.push('start'); }
    public onEditorDestroy(): void { order.push('release'); }
  }
  const container = new Container();
  registerPluginServices(container, [Owner, Cells], 'Test');
  expect(() => registerPluginServices(container, [Owner], 'Test')).toThrow(/Duplicate/);
  const owner = container.resolve<Owner>(Owner.symbol);
  expect(owner).toBe(container.resolve(Owner.symbol));
  registerPluginContributions([owner], { commands: {}, queries: {}, observations: {}, session: {}, extensions: {} });
  const teardown = new EditorLifecycleStack();
  const plugins = businessPluginLifecycle(teardown, undefined);
  plugins.register(owner);
  plugins.register({
    start: () => { throw new Error('startup'); },
    onEditorDestroy: () => { order.push('release failed feature'); throw new Error('cleanup'); },
  });
  plugins.initialize();
  plugins.initialize();
  expect(() => plugins.start()).toThrow('startup');
  expect(() => teardown.dispose()).toThrow('cleanup');
  teardown.dispose();
  expect(order).toEqual(['services', 'commands', 'queries', 'observations', 'session', 'extensions',
    'initialize', 'start', 'release failed feature', 'release']);
  container.reset();
});

test('history isolates editor stacks and listener writes, moves entries only on commit and invalidates unsafe replays', () => {
  const container = new Container();
  const platform = { warn: jest.fn() };
  container.registerInstance(Platform.symbol, platform);
  container.register(HistoryPlugin.symbol, HistoryPlugin, Scope.Singleton);
  const history = container.resolve<HistoryPlugin>(HistoryPlugin.symbol);
  const writer = history.register<number>('Test');
  expect(() => history.register('Other')).toThrow(/closed/);
  const events: boolean[] = [];
  history.subscribe((snapshot) => {
    Object.assign(snapshot, { canUndo: false });
    throw new Error('listener');
  });
  history.subscribe(({ canUndo }) => {
    events.push(canUndo, isInsideCommandExecution());
  });
  runInsideCommandExecution('edit', () => {
    for (let i = 0; i < 103; i++) writer.record(i);
    writer.publish();
  });
  expect(writer.undoStack).toHaveLength(100);
  expect(writer.undoStack[0]).toBe(3);
  expect(events).toEqual([true, false]);
  expect(platform.warn).toHaveBeenCalledTimes(1);
  expect(() => writer.complete('undo', () => { throw new Error('prepare'); })).toThrow('prepare');
  expect(writer.peek('undo')).toBe(102);
  expect(writer.peek('redo')).toBeUndefined();
  writer.complete('undo');
  expect(writer.peek('redo')).toBe(102);
  writer.record(103);
  expect(writer.peek('redo')).toBeUndefined();
  writer.replace([1, 2], [4, 5]);
  writer.rebase(10, (entry, other) => ({ entry: entry + other, other: other + 1 }));
  expect(writer.undoStack).toEqual([12, 12]);
  expect(writer.redoStack).toEqual([15, 15]);
  writer.rebase(1, () => { throw new Error('unsupported relation'); });
  expect(history.getStatus()).toEqual({ canUndo: false, canRedo: false });
  writer.dispose();
  writer.dispose();
  expect(() => history.subscribe(() => {})).toThrow(/released/);
  expect(() => writer.record(3)).toThrow(/released/);
  expect(() => history.register('Other')).toThrow(/closed/);
  container.reset();
});

test('collaboration accepts one delivery for a registered owner, suppresses echo and detaches a borrowed channel', () => {
  const manager = new PluginManager();
  const cells = new Cells();
  manager.registerPlugin(cells);
  const subscribe = jest.fn<() => void, Parameters<ConstructorParameters<typeof CollaborationPlugin>[1]>>(() => stop);
  const stop = jest.fn();
  const plugin = new CollaborationPlugin(manager, subscribe);
  const detach = jest.fn();
  const attachRemoteApplier = jest.fn<() => void, Parameters<EditorCollaborationChannel['attachRemoteApplier']>>(() => detach);
  const channel: EditorCollaborationChannel = {
    registerContributor: jest.fn(),
    attachRemoteApplier,
    submitLocal: jest.fn(),
  };
  const binding = plugin.register(channel);
  expect(() => plugin.register(channel)).toThrow(/closed/);
  const dispatch = jest.fn((id: number) => {
    const transaction = binding.receive(id);
    expect(transaction.pluginKey).toBe(cells.key);
    expect(transaction.getMeta(TRANSACTION_ORIGIN_META_KEY)).toBe(TransactionOrigin.Remote);
    subscribe.mock.calls[0]![0]({ transactions: [transaction] });
    expect(() => binding.receive(id)).toThrow(/pending/);
  });
  binding.start(dispatch);
  binding.start(dispatch);
  expect(channel.registerContributor).toHaveBeenCalledTimes(1);
  expect(attachRemoteApplier).toHaveBeenCalledTimes(1);
  const receive = attachRemoteApplier.mock.calls[0]![0];
  const operations = [{ p: [0, 0], [MatrixOTActionName.UpdateCell]: { value: 'new', prev: null } }];
  const effect = { ownerId: 'test.cells', operations, serverRevision: 1 };
  expect(() => receive({ ...effect, ownerId: 'unregistered' })).toThrow(/owner/);
  receive(effect);
  expect(dispatch).toHaveBeenCalledTimes(2);
  expect(channel.submitLocal).not.toHaveBeenCalled();
  expect('submit' in binding).toBe(false);
  expect(subscribe).toHaveBeenCalledTimes(1);
  subscribe.mock.calls[0]![0]({ transactions: [createTransaction(cells.key), createTransaction(cells.key, operations)] });
  expect(channel.submitLocal).toHaveBeenCalledTimes(1);
  expect((channel.submitLocal as jest.Mock).mock.calls[0][1][0]).not.toBe(operations[0]);
  binding.dispose();
  binding.dispose();
  expect(detach).toHaveBeenCalledTimes(1);
  expect(stop).toHaveBeenCalledTimes(1);
  expect(() => receive(effect)).toThrow(/released/);
  expect(() => binding.start(dispatch)).toThrow(/released/);
});
