import { createTestChannel } from './createTestChannel';
import { Injectable } from '@searsuite/sear-foundation-di';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import {
  BasePlugin,
  BaseDocumentPlugin,
  type BasePluginRuntime,
  type BasePluginRuntimeContext,
} from '@searsuite/sear-assembly-base';
import { createTransaction, type Transaction } from '@searsuite/sear-domain-transaction';
import type { OTOperation } from '@searsuite/sear-domain-ot';
import { createHeadlessBaseBookEditor } from '../src';
import { createBaseSnapshot, type BaseSnapshot } from '@searsuite/sear-domain-base';
import {
  BaseNavigationObservation,
  ReadBaseNavigationQuery,
  SelectBaseViewCommand,
  SelectBaseTableCommand,
  ToggleBaseTableCommand,
  BaseChangesObservation,
  BaseDocumentObservation,
  ChangeBaseTableCommand,
  ChangeBaseFieldCommand,
  ChangeBaseRecordCommand,
  ChangeBaseViewCommand,
  ReadBaseDocumentQuery,
  SetBaseValueCommand,
  SetBaseOptionCommand,
  SetBaseLinkCommand,
  CaptureBaseSessionStateCommand,
  BaseHistoryStatusObservation,
  ReadBaseHistoryStatusQuery,
  UndoBaseCommand,
  RedoBaseCommand,
  type BaseChangesEvent,
} from '@searsuite/sear-assembly-base';
import {
  createBaseViewOTOperations,
  createBaseTableOTOperations,
  BaseTableOT,
  BaseTableTransactionOT,
  createBuiltinTransactionOTRegistry,
  OTTransformPriority,
  createBaseValueOTOperation,
} from '@searsuite/sear-domain-ot';
import { TransactionOrigin } from '@searsuite/sear-domain-transaction';

function fixture(): BaseSnapshot {
  const state = createBaseSnapshot();
  state.tableOrder = ['t'];
  state.tables['t'] = {
    name: 'Tasks',
    primaryFieldId: 'title',
    fieldOrder: ['title', 'count'],
    fields: { title: { type: 'text', name: 'Title' }, count: { type: 'number', name: 'Count' } },
    records: { r: { values: { title: 'Draft' } } },
    recordOrder: ['r'],
    views: {},
    viewOrder: [],
  };
  return state;
}
const cell = { tableId: 't', recordId: 'r', fieldId: 'title' };

test('input, query reads and publications are detached from committed data', () => {
  const state = fixture();
  const editor = createHeadlessBaseBookEditor({ documentState: state });
  const listener = jest.fn();
  const stop = editor.observations.subscribe(BaseDocumentObservation, listener);
  expect(listener).toHaveBeenCalledWith(fixture());
  state.tables['t'].name = 'Input changed';
  const copy = editor.queries.run(ReadBaseDocumentQuery, undefined);
  copy.tables['t'].name = 'Read changed';
  expect(editor.queries.run(ReadBaseDocumentQuery, undefined)).toEqual(fixture());
  editor.commands.run(SetBaseValueCommand, { ...cell, value: 'Edited' });
  expect(listener).toHaveBeenCalledTimes(2);
  expect(listener.mock.calls[1][0].tables.t.records.r.values.title).toBe('Edited');
  stop();
  editor.commands.run(SetBaseValueCommand, { ...cell, value: null });
  expect(listener).toHaveBeenCalledTimes(2);
  expect(editor.commands.run(CaptureBaseSessionStateCommand, undefined).result).toEqual({
    'base.history': { undoStack: [expect.any(Array), expect.any(Array)], redoStack: [] },
  });
  editor.destroy();
  editor.destroy();
  expect(() => editor.commands.run(SetBaseValueCommand, { ...cell, value: 'Late' })).toThrow();
});

test('two clients rebase and invert remote writes with the right origin', () => {
  const leftChannel = createTestChannel('base.document');
  const left = createHeadlessBaseBookEditor({ collaboration: leftChannel, documentState: fixture() });
  const rightChannel = createTestChannel('base.document');
  const right = createHeadlessBaseBookEditor({ collaboration: rightChannel, documentState: fixture() });
  const a: BaseChangesEvent[] = [];
  const b: BaseChangesEvent[] = [];
  left.observations.subscribe(BaseChangesObservation, (event) => a.push(event));
  right.observations.subscribe(BaseChangesObservation, (event) => b.push(event));
  left.commands.run(SetBaseValueCommand, { ...cell, value: 'Left' });
  right.commands.run(SetBaseValueCommand, { ...cell, value: 'Right' });
  const pair = createBuiltinTransactionOTRegistry().transformPair(
    BaseTableTransactionOT,
    a[0]!.operations,
    BaseTableTransactionOT,
    b[0]!.operations,
    OTTransformPriority.LEFT,
  );
  leftChannel.receive(pair.right);
  rightChannel.receive(pair.left);
  expect(right.queries.run(ReadBaseDocumentQuery, undefined)).toEqual(
    left.queries.run(ReadBaseDocumentQuery, undefined),
  );
  expect(b[0]).toMatchObject({ revision: 1, origin: TransactionOrigin.Local });
  expect(b[1]).toMatchObject({ revision: 2, origin: TransactionOrigin.Remote });
  expect(a).toHaveLength(1);
  rightChannel.receive(BaseTableOT.invert(pair.left));
  expect(right.queries.run(ReadBaseDocumentQuery, undefined).tables['t'].records['r'].values['title']).toBe('Right');
  for (const channel of [leftChannel, rightChannel]) {
    expect(channel.registerContributor).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: 'base.document', definition: BaseTableTransactionOT }),
    );
    expect(channel.submitLocal).toHaveBeenCalledTimes(1);
    expect(channel.submitLocal).toHaveBeenCalledWith('base.document', expect.any(Array));
  }
  expect(left.commands.has('base.operations.apply')).toBe(false);
  expect(() => leftChannel.receive([{ p: [] }])).toThrow();
  expect(() => left.commands.run(defineCommand<'base', number, void>('base.collaboration.receive'), 1)).toThrow(
    /pending/,
  );
  expect(() => leftChannel.receive([], 'unknown')).toThrow(/owner/);
  left.destroy();
  expect(() => leftChannel.receive([])).toThrow(/detached/);
  right.destroy();
});

test('invalid operations roll back the batch and recovery publishes revision one', () => {
  const editorChannel = createTestChannel('base.document');
  const editor = createHeadlessBaseBookEditor({ collaboration: editorChannel, documentState: fixture() });
  const events = jest.fn();
  editor.observations.subscribe(BaseChangesObservation, events);
  const op = createBaseValueOTOperation('t', 'r', 'title', 'Draft', 'Changed');
  expect(() => editorChannel.receive([op, op])).toThrow();
  expect(() => editor.commands.run(SetBaseValueCommand, { ...cell, fieldId: 'count', value: 'invalid' })).toThrow();
  expect(editor.queries.run(ReadBaseDocumentQuery, undefined)).toEqual(fixture());
  expect(events).not.toHaveBeenCalled();
  editor.commands.run(SetBaseValueCommand, { ...cell, fieldId: 'count', value: 0 });
  expect(events).toHaveBeenCalledWith(expect.objectContaining({ revision: 1 }));
  editor.destroy();
});

test('build, link, reorder and restore a table through commands', () => {
  const editor = createHeadlessBaseBookEditor({ documentState: createBaseSnapshot() });
  editor.commands.run(ChangeBaseTableCommand, {
    tableId: 't',
    change: { action: 'insert', value: fixture().tables['t'] },
  });
  editor.commands.run(ChangeBaseFieldCommand, {
    tableId: 't',
    fieldId: 'tags',
    change: {
      action: 'insert',
      value: { name: 'Tags', type: 'multiSelect', options: { a: { name: 'A' } }, optionOrder: ['a'] },
    },
  });
  editor.commands.run(ChangeBaseFieldCommand, {
    tableId: 't',
    fieldId: 'related',
    change: { action: 'insert', value: { name: 'Related', type: 'relation', targetTableId: 't' } },
  });
  editor.commands.run(ChangeBaseViewCommand, {
    tableId: 't',
    viewId: 'all',
    change: {
      action: 'insert',
      value: { type: 'grid', name: 'All', visibleFieldIds: ['title', 'tags', 'related'], sort: [] },
    },
  });
  editor.commands.run(ChangeBaseRecordCommand, {
    tableId: 't',
    recordId: 'second',
    change: { action: 'insert', before: 'r', record: { values: { title: 'Second' } } },
  });
  editor.commands.run(SetBaseOptionCommand, { ...cell, fieldId: 'tags', optionId: 'a', selected: true });
  editor.commands.run(SetBaseLinkCommand, {
    linked: true,
    link: { tableId: 't', recordId: 'r', fieldId: 'related', targetTableId: 't', targetRecordId: 'second' },
  });
  const saved = editor.queries.run(ReadBaseDocumentQuery, undefined);
  expect(saved.tables['t'].recordOrder).toEqual(['second', 'r']);
  expect(saved.tables['t'].records['r'].values['tags']).toEqual(['a']);
  expect(Object.keys(saved.links)).toHaveLength(1);
  editor.commands.run(ChangeBaseFieldCommand, { tableId: 't', fieldId: 'related', change: { action: 'delete' } });
  expect(editor.queries.run(ReadBaseDocumentQuery, undefined).links).toEqual({});
  const restored = createHeadlessBaseBookEditor({ documentState: saved });
  expect(restored.queries.run(ReadBaseDocumentQuery, undefined)).toEqual(saved);
  restored.destroy();
  editor.destroy();
});

test('initialization errors release installed owners and reject duplicate registrations', () => {
  const disposed = jest.fn();
  @Injectable()
  class Tracker extends BasePlugin<number> {
    public static readonly symbol = Symbol.for('test.base.tracker');
    public constructor() {
      super({ key: new PluginKey('BaseTracker'), state: 0 });
    }
    public apply() {
      return null;
    }
    public onEditorDestroy() {
      disposed();
    }
  }
  expect(() => createHeadlessBaseBookEditor({ documentState: fixture(), plugins: [Tracker, Tracker] })).toThrow(
    /Duplicate/,
  );
  expect(() =>
    createHeadlessBaseBookEditor({
      documentState: fixture(),
      plugins: [Tracker],
      onCreated: () => {
        throw new Error('startup');
      },
    }),
  ).toThrow('startup');
  expect(disposed).toHaveBeenCalledTimes(1);
});

test('a nested BaseBook command cannot borrow the suspended book’s commit authority', () => {
  const edit = defineCommand<'base', void, void>('test.base.nestedEdit');
  let writeFirst: (() => void) | undefined;
  let runSecond: () => void;
  @Injectable()
  class NestedEdit extends BasePlugin<null> {
    public static readonly symbol = Symbol.for('test.base.nestedEdit');
    public constructor() {
      super({ key: new PluginKey('NestedEdit'), state: null });
    }
    public configure({ runtime, container }: BasePluginRuntimeContext) {
      const document = container.resolve<BaseDocumentPlugin>(BaseDocumentPlugin.symbol);
      const write = () => runtime.commit(
        createTransaction(document.key, [createBaseValueOTOperation('t', 'r', 'title', 'Draft', 'Committed')]),
      );
      if (!writeFirst) {
        writeFirst = write;
        runtime.commands.register(edit, () => {
          runSecond();
          write();
        });
      } else {
        runtime.commands.register(edit, () => {
          expect(writeFirst).toThrow(/command/);
          write();
        });
      }
    }
    public apply() {
      return null;
    }
  }
  const open = () => createHeadlessBaseBookEditor({ documentState: fixture(), plugins: [NestedEdit] });
  const first = open();
  const second = open();
  runSecond = () => second.commands.run(edit, undefined);
  try {
    first.commands.run(edit, undefined);
    for (const book of [first, second]) {
      const title = () => book.queries.run(ReadBaseDocumentQuery, undefined).tables['t'].records['r'].values['title'];
      expect(title()).toBe('Committed');
      book.commands.run(UndoBaseCommand, undefined);
      expect(title()).toBe('Draft');
    }
    expect(writeFirst).toThrow(/command/);
  } finally {
    second.destroy();
    first.destroy();
  }
});

test('a rejected remote batch never leaks into another owner or publishes staged state', () => {
  const reject = defineCommand<'base', void, void>('test.base.reject');
  const retained: BasePluginRuntime[] = [];
  @Injectable()
  class Secondary extends BasePlugin<number> {
    public static readonly symbol = Symbol.for('test.base.secondary');
    public constructor() {
      super({ key: new PluginKey('Secondary'), state: 0 });
    }
    public configure({ runtime, container }: BasePluginRuntimeContext) {
      retained.push(runtime);
      const document = container.resolve<BaseDocumentPlugin>(BaseDocumentPlugin.symbol);
      runtime.commands.register(reject, () =>
        runtime.commit([
          createTransaction(document.key, [createBaseValueOTOperation('t', 'r', 'title', 'Draft', 'Proposed')]),
          createTransaction(this.key, [{ p: [], fail: true }]),
        ]),
      );
    }
    public apply(_: number, transaction: Transaction<OTOperation>) {
      if (transaction.pluginKey.key !== this.key.key) return null;
      throw new Error('secondary failed');
    }
  }
  const editor = createHeadlessBaseBookEditor({ documentState: fixture(), plugins: [Secondary] });
  const events = jest.fn();
  editor.observations.subscribe(BaseChangesObservation, events);
  expect(() => editor.commands.run(reject, undefined)).toThrow(/secondary failed/);
  expect(() => retained[0]!.commit([])).toThrow(/command/);
  expect(editor.queries.run(ReadBaseDocumentQuery, undefined)).toEqual(fixture());
  expect(events).not.toHaveBeenCalled();
  editor.commands.run(SetBaseValueCommand, { ...cell, value: 'Committed' });
  expect(events).toHaveBeenCalledTimes(1);
  editor.destroy();
});

test('Base routes cell changes by their semantic action and excludes OT payload keys', () => {
  const called = jest.fn();
  @Injectable()
  class CellObserver extends BasePlugin<number> {
    public static readonly symbol = Symbol.for('test.base.cell-observer');
    public override readonly interestedIn = ['setValue'];
    public constructor() {
      super({ key: new PluginKey('CellObserver'), state: 0 });
    }
    public apply(state: number) {
      called();
      return state + 1;
    }
  }
  @Injectable()
  class PayloadObserver extends BasePlugin<number> {
    public static readonly symbol = Symbol.for('test.base.payload-observer');
    public override readonly interestedIn = ['prev'];
    public constructor() {
      super({ key: new PluginKey('PayloadObserver'), state: 0 });
    }
    public apply(): never {
      throw new Error('Payload keys must not dispatch Base edits.');
    }
  }
  const editor = createHeadlessBaseBookEditor({ documentState: fixture(), plugins: [CellObserver, PayloadObserver] });
  editor.commands.run(SetBaseValueCommand, { ...cell, value: 'Changed' });
  expect(called).toHaveBeenCalledTimes(1);
  editor.destroy();
});

test('a channel rejected during startup cannot retain an editor after teardown', () => {
  const channel = createTestChannel('base.document');
  expect(() =>
    createHeadlessBaseBookEditor({
      documentState: fixture(),
      collaboration: channel,
      onCreated: () => {
        throw new Error('after attach');
      },
    }),
  ).toThrow(/after attach/);
  expect(() => channel.receive([])).toThrow(/detached/);
  const next = createHeadlessBaseBookEditor({ documentState: fixture(), collaboration: channel });
  const events = jest.fn();
  next.observations.subscribe(BaseChangesObservation, events);
  channel.receive([createBaseValueOTOperation('t', 'r', 'title', 'Draft', 'Synced')]);
  expect(next.queries.run(ReadBaseDocumentQuery, undefined).tables['t'].records['r'].values['title']).toBe('Synced');
  expect(events).toHaveBeenCalledTimes(1);
  expect(channel.submitLocal).not.toHaveBeenCalled();
  next.destroy();
});

test('BaseBook keeps per-table navigation local and reconciles remote view and table removal', () => {
  const state = fixture();
  const table = state.tables['t'];
  table.viewOrder = ['all', 'board'];
  table.views = {
    all: { type: 'grid', name: 'All', visibleFieldIds: ['title'], sort: [] },
    board: { type: 'kanban', name: 'Board', visibleFieldIds: ['title'], sort: [] },
  };
  state.tables['other'] = fixture().tables['t'];
  state.tableOrder.push('other');
  const channel = createTestChannel('base.document');
  const book = createHeadlessBaseBookEditor({ documentState: state, collaboration: channel });
  const read = () => book.queries.run(ReadBaseNavigationQuery, undefined);
  const snapshot = () => book.queries.run(ReadBaseDocumentQuery, undefined);
  const listener = jest.fn();
  const stop = book.observations.subscribe(BaseNavigationObservation, listener);
  expect(listener).toHaveBeenCalledWith(expect.objectContaining({ tableId: 't', viewId: 'all' }));
  expect(read().tables[0]).not.toHaveProperty('records');
  expect(book.commands.has('base.navigation.scroll')).toBe(false);
  expect(book.queries.has('base.viewport.read')).toBe(false);
  expect(() => book.commands.run(SelectBaseViewCommand, { tableId: 'other', viewId: 'board' })).toThrow(/view/);
  expect(() => book.commands.run(ToggleBaseTableCommand, { tableId: 'missing' })).toThrow(/table/);
  book.commands.run(SelectBaseViewCommand, { tableId: 't', viewId: 'all' });
  expect(listener).toHaveBeenCalledTimes(1);
  book.commands.run(SelectBaseViewCommand, { tableId: 't', viewId: 'board' });
  book.commands.run(ToggleBaseTableCommand, { tableId: 't' });
  expect(read().tables[0].expanded).toBe(false);
  book.commands.run(SelectBaseTableCommand, { tableId: 'other' });
  expect(read().viewId).toBeNull();
  book.commands.run(SelectBaseTableCommand, { tableId: 't' });
  expect(read()).toMatchObject({ tableId: 't', viewId: 'board' });
  expect(read().tables[0].expanded).toBe(true);
  expect(snapshot()).toEqual(state);
  expect(channel.submitLocal).not.toHaveBeenCalled();
  const count = listener.mock.calls.length;
  book.commands.run(SetBaseValueCommand, { ...cell, value: 'Edited' });
  expect(listener).toHaveBeenCalledTimes(count);
  book.commands.run(ChangeBaseTableCommand, { tableId: 't', change: { action: 'move' } });
  expect(read().tables.map((t) => t.id)).toEqual(['other', 't']);
  expect(read().viewId).toBe('board');
  channel.receive(createBaseViewOTOperations(snapshot(), 't', 'board', { action: 'delete' }));
  expect(read().viewId).toBe('all');
  channel.receive(createBaseTableOTOperations(snapshot(), 't', { action: 'delete' }));
  expect(read()).toMatchObject({ tableId: 'other', viewId: null });
  channel.receive(createBaseTableOTOperations(snapshot(), 'other', { action: 'delete' }));
  expect(read()).toEqual({ tableId: null, viewId: null, tables: [] });
  expect(listener).toHaveBeenCalledTimes(count + 4);
  expect(channel.submitLocal).toHaveBeenCalledTimes(2);
  stop();
  book.destroy();
  expect(() => channel.receive([])).toThrow(/detached/);
});

test('a nested navigation command cannot replay stale state to other observers', () => {
  const state = fixture();
  state.tables['other'] = fixture().tables['t'];
  state.tableOrder.push('other');
  const book = createHeadlessBaseBookEditor({ documentState: state });
  const seen: (string | null)[] = [];
  book.observations.subscribe(BaseNavigationObservation, (snapshot) => {
    Object.assign(snapshot.tables[0], { name: 'local copy' });
    if (snapshot.tableId === 'other') book.commands.run(SelectBaseTableCommand, { tableId: 't' });
  });
  book.observations.subscribe(BaseNavigationObservation, (snapshot) => seen.push(snapshot.tableId));
  book.commands.run(SelectBaseTableCommand, { tableId: 'other' });
  expect(seen).toEqual(['t', 't']);
  const copy = book.queries.run(ReadBaseNavigationQuery, undefined);
  expect(copy.tables[0].name).toBe('Tasks');
  Object.assign(copy.tables[0], { name: 'mutated' });
  expect(book.queries.run(ReadBaseNavigationQuery, undefined).tables[0].name).toBe('Tasks');
  book.destroy();
});

test('Base replays committed OT by stable owner across a session remount without undoing remote cells', () => {
  const channel = createTestChannel('base.document');
  const editor = createHeadlessBaseBookEditor({ documentState: fixture(), collaboration: channel });
  const events: BaseChangesEvent[] = [];
  const status = jest.fn();
  editor.observations.subscribe(BaseHistoryStatusObservation, status);
  editor.observations.subscribe(BaseChangesObservation, (event) => events.push(event));
  expect(status).toHaveBeenCalledWith({ canUndo: false, canRedo: false });
  expect(editor.commands.run(UndoBaseCommand, undefined).result).toBe(false);
  editor.commands.run(SetBaseValueCommand, { ...cell, value: 'Edited' });
  expect(status).toHaveBeenLastCalledWith({ canUndo: true, canRedo: false });
  channel.receive([createBaseValueOTOperation('t', 'r', 'count', null, 13)]);
  expect(editor.commands.run(UndoBaseCommand, undefined).result).toBe(true);
  expect(events.map((event) => event.origin)).toEqual([
    TransactionOrigin.Local, TransactionOrigin.Remote, TransactionOrigin.History,
  ]);
  expect(channel.submitLocal).toHaveBeenCalledTimes(2);
  expect(status).toHaveBeenLastCalledWith({ canUndo: false, canRedo: true });
  const documentState = editor.queries.run(ReadBaseDocumentQuery, undefined);
  expect(documentState.tables['t'].records['r'].values).toEqual({ title: 'Draft', count: 13 });
  const sessionState = editor.commands.run(CaptureBaseSessionStateCommand, undefined).result;
  editor.destroy();

  const restored = createHeadlessBaseBookEditor({ documentState, sessionState });
  expect(restored.queries.run(ReadBaseHistoryStatusQuery, undefined)).toEqual({ canUndo: false, canRedo: true });
  expect(restored.commands.run(RedoBaseCommand, undefined).result).toBe(true);
  expect(restored.queries.run(ReadBaseDocumentQuery, undefined).tables['t'].records['r'].values).toEqual({
    title: 'Edited', count: 13,
  });
  restored.commands.run(UndoBaseCommand, undefined);
  restored.commands.run(SetBaseValueCommand, { ...cell, value: 'Branch' });
  expect(restored.commands.run(RedoBaseCommand, undefined).result).toBe(false);
  restored.destroy();
});

test('a rejected replay leaves the Base history stacks and publications untouched', () => {
  const editor = createHeadlessBaseBookEditor({ documentState: fixture() });
  editor.commands.run(SetBaseValueCommand, { ...cell, value: 'Other' });
  const sessionState = editor.commands.run(CaptureBaseSessionStateCommand, undefined).result;
  editor.destroy();
  const stale = createHeadlessBaseBookEditor({ documentState: fixture(), sessionState });
  const status = jest.fn();
  const commits = jest.fn();
  stale.observations.subscribe(BaseHistoryStatusObservation, status);
  stale.observations.subscribe(BaseChangesObservation, commits);
  expect(() => stale.commands.run(UndoBaseCommand, undefined)).toThrow();
  expect(stale.queries.run(ReadBaseHistoryStatusQuery, undefined)).toEqual({ canUndo: true, canRedo: false });
  expect(stale.commands.run(CaptureBaseSessionStateCommand, undefined).result).toEqual(sessionState);
  expect(status).toHaveBeenCalledTimes(1);
  expect(commits).not.toHaveBeenCalled();
  stale.destroy();
});
