import { Injectable } from '@searsuite/sear-foundation-di';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { defineCommand } from '@searsuite/sear-foundation-common';
import {
  BaseFormulaProviders,
  BasePlugin,
  type BasePluginServiceContext,
  type BasePluginRuntimeContext,
} from '@searsuite/sear-assembly-base';
import { IFormulaParser, IFunctionRegistry, IDependencyGraph } from '@searsuite/sear-domain-formula-engine';
import { createBaseSnapshot, type BaseSnapshot } from '@searsuite/sear-domain-base';
import {
  ChangeBaseFieldCommand,
  ChangeBaseRecordCommand,
  ReadBaseCellQuery,
  ReadBaseRecordQuery,
  ReadBaseDocumentQuery,
  SetBaseValueCommand,
  SetBaseOptionCommand,
  BaseChangesObservation,
  type BaseChangesEvent,
} from '@searsuite/sear-assembly-base';
import { BaseTableOT, createBaseValueOTOperation } from '@searsuite/sear-domain-ot';
import { createHeadlessBaseBookEditor } from '../src';
import { createTestChannel } from './createTestChannel';

function fixture(): BaseSnapshot {
  const state = createBaseSnapshot();
  state.tableOrder = ['t'];
  state.tables['t'] = {
    name: 'Orders',
    primaryFieldId: 'qty',
    fields: {
      qty: { type: 'number', name: 'Quantity' },
      price: { name: 'Price', type: 'number' },
      total: { name: 'Amount', type: 'formula', formula: '=ROUND(Field[price]*Field[qty], 2)' },
      summary: {
        name: 'Summary',
        type: 'formula',
        formula: '=IF(Field[total]>10, "Big", "Small") & ":" & Field[total]',
      },
    },
    fieldOrder: ['qty', 'summary', 'price', 'total'],
    records: { a: { values: { qty: 2, price: 5.555 } }, b: { values: { qty: 1, price: 2 } } },
    recordOrder: ['a', 'b'],
    views: {},
    viewOrder: [],
  };
  return state;
}

const row = { tableId: 't', recordId: 'a' };
const amount = { ...row, fieldId: 'total' };
const quantity = { ...row, fieldId: 'qty' };

test('headless queries share scalar functions, recalculate chains and keep OT and snapshots source-only', () => {
  const doc = fixture();
  const editor = createHeadlessBaseBookEditor({ documentState: doc });
  const events: BaseChangesEvent[] = [];
  editor.observations.subscribe(BaseChangesObservation, (event) => events.push(event));
  const values = () => editor.queries.run(ReadBaseRecordQuery, row);
  expect(values()).toEqual({ price: 5.555, qty: 2, total: 11.11, summary: 'Big:11.11' });
  expect(editor.queries.run(ReadBaseCellQuery, { ...amount, recordId: 'b' })).toBe(2);
  expect(events).toHaveLength(0);
  editor.commands.run(SetBaseValueCommand, { ...quantity, value: 1 });
  expect(values()).toMatchObject({ total: 5.56, summary: 'Small:5.56' });
  expect(events).toHaveLength(1);
  expect(events[0]!.operations).toHaveLength(1);
  const saved = editor.queries.run(ReadBaseDocumentQuery, undefined);
  expect(saved.tables['t'].records['a'].values).toEqual({ qty: 1, price: 5.555 });
  const restored = createHeadlessBaseBookEditor({ documentState: JSON.parse(JSON.stringify(saved)) });
  expect(restored.queries.run(ReadBaseRecordQuery, row)).toEqual(values());
  expect(doc.tables['t'].records['a'].values['qty']).toBe(2);
  editor.destroy();
  restored.destroy();
});

test('semantic writes and forged record values cannot persist calculated cells', () => {
  const editor = createHeadlessBaseBookEditor({ documentState: fixture() });
  const listener = jest.fn();
  editor.observations.subscribe(BaseChangesObservation, listener);
  for (const value of [42, null])
    expect(() => editor.commands.run(SetBaseValueCommand, { ...amount, value })).toThrow();
  expect(() => editor.commands.run(SetBaseOptionCommand, { ...amount, optionId: 'x', selected: false })).toThrow();
  expect(() =>
    editor.commands.run(ChangeBaseRecordCommand, {
      tableId: 't',
      recordId: 'bad',
      change: { action: 'insert', record: { values: { total: 1 } } },
    }),
  ).toThrow();
  expect(listener).not.toHaveBeenCalled();
  expect(editor.queries.run(ReadBaseDocumentQuery, undefined)).toEqual(fixture());
  editor.destroy();
});

test('field IDs survive renaming and reordering, removal and inverse replay invalidate bindings', () => {
  const channel = createTestChannel('base.document');
  const editor = createHeadlessBaseBookEditor({ documentState: fixture(), collaboration: channel });
  const changes: BaseChangesEvent[] = [];
  editor.observations.subscribe(BaseChangesObservation, (e) => changes.push(e));
  const read = () => editor.queries.run(ReadBaseCellQuery, amount);
  expect(read()).toBe(11.11);
  editor.commands.run(ChangeBaseFieldCommand, {
    tableId: 't',
    fieldId: 'price',
    change: { action: 'update', value: { name: 'Unit price', type: 'number' } },
  });
  editor.commands.run(ChangeBaseFieldCommand, {
    tableId: 't',
    fieldId: 'price',
    change: { action: 'move', before: 'qty' },
  });
  expect(read()).toBe(11.11);
  editor.commands.run(ChangeBaseFieldCommand, { tableId: 't', fieldId: 'price', change: { action: 'delete' } });
  expect(read()).toEqual({ kind: 'error', code: '#REF!' });
  channel.receive(BaseTableOT.invert([...changes[2]!.operations]));
  expect(read()).toBe(11.11);
  editor.destroy();
});

test('two editors exchange formula definitions and prospective edits without broadcasting derived values', () => {
  const local = createTestChannel('base.document');
  const remote = createTestChannel('base.document');
  const left = createHeadlessBaseBookEditor({ documentState: fixture(), collaboration: local });
  const right = createHeadlessBaseBookEditor({ documentState: fixture(), collaboration: remote });
  const read = () => right.queries.run(ReadBaseCellQuery, amount);
  expect(read()).toBe(11.11);
  left.commands.run(ChangeBaseFieldCommand, {
    tableId: 't',
    fieldId: 'total',
    change: { action: 'update', value: { name: 'Amount', type: 'formula', formula: '=SUM(Field[qty], 5)' } },
  });
  remote.receive(local.submitLocal.mock.calls[0]![1]);
  expect(read()).toBe(7);
  expect(() =>
    remote.receive([
      createBaseValueOTOperation('t', 'a', 'qty', 2, 4),
      createBaseValueOTOperation('t', 'a', 'total', null, 9),
    ]),
  ).toThrow();
  expect(read()).toBe(7);
  left.commands.run(SetBaseValueCommand, { ...quantity, value: 3 });
  remote.receive(local.submitLocal.mock.calls[1]![1]);
  expect(read()).toBe(8);
  expect(remote.submitLocal).not.toHaveBeenCalled();
  expect(left.queries.run(ReadBaseDocumentQuery, undefined)).toEqual(
    right.queries.run(ReadBaseDocumentQuery, undefined),
  );
  left.destroy();
  right.destroy();
});

test('cycles, malformed input, missing references and unsupported Sheet references remain local errors', () => {
  const doc = fixture();
  const t = doc.tables['t'];
  const expressions = {
    loop: '=Field[other]',
    other: '=Field[loop]',
    self: '=Field[self]',
    broken: '=1+',
    ref: '=Field[removed]',
    bad: '=A1',
    invalid: '=UNKNOWN(1)',
    division: '=1/0',
    safe: '=IFERROR(Field[division],42)',
    literal: '="Field[price]"',
    random: '=RAND()',
    mixed: '=FIELD("qty")+Field[price]',
  };
  for (const [id, formula] of Object.entries(expressions)) {
    t.fieldOrder.push(id);
    t.fields[id] = { name: id, type: 'formula', formula };
  }
  const editor = createHeadlessBaseBookEditor({ documentState: doc });
  const result = editor.queries.run(ReadBaseRecordQuery, row);
  expect(result).toMatchObject({
    loop: { code: '#CALC!' },
    other: { code: '#CALC!' },
    self: { code: '#CALC!' },
    broken: { code: '#VALUE!' },
    ref: { code: '#REF!' },
    bad: { code: '#REF!' },
    invalid: { code: '#NAME?' },
    division: { code: '#DIV/0!' },
    safe: 42,
    literal: 'Field[price]',
    random: { code: '#NAME?' },
    mixed: 7.555,
    total: 11.11,
  });
  expect(() => editor.queries.run(ReadBaseCellQuery, { ...amount, fieldId: 'unknown' })).toThrow();
  editor.destroy();
});

test('formula inputs use shared date serials, selection labels and the current record only', () => {
  const state = fixture();
  const table = state.tables['t'];
  const options = { ready: { name: 'Ready' }, open: { name: 'Open' } };
  const optionOrder = ['ready', 'open'];
  Object.assign(table.fields, {
    due: { type: 'date', name: 'Due' },
    created: { type: 'dateTime', name: 'Created' },
    status: { type: 'singleSelect', name: 'Status', options, optionOrder },
    tags: { type: 'multiSelect', name: 'Tags', options, optionOrder },
    active: { type: 'checkbox', name: 'Active' },
    dated: { type: 'formula', name: 'Date delta', formula: '=YEAR(Field[due])+DAY(Field[created])' },
    details: {
      type: 'formula',
      name: 'Details',
      formula: '=IF(Field[active],UPPER(Field[status])&":"&Field[tags],"off")',
    },
  });
  table.fieldOrder = Object.keys(table.fields);
  Object.assign(table.records['a'].values, {
    due: '2025-12-12',
    created: Date.UTC(2024, 0, 7),
    status: 'ready',
    tags: ['open', 'ready'],
    active: true,
  });
  const editor = createHeadlessBaseBookEditor({ documentState: state });
  const a = editor.queries.run(ReadBaseRecordQuery, row);
  expect(a).toMatchObject({ dated: 2032, details: 'READY:Ready, Open' });
  expect(editor.queries.run(ReadBaseCellQuery, { ...row, fieldId: 'tags' })).toEqual(['open', 'ready']);
  expect(editor.queries.run(ReadBaseCellQuery, { ...row, fieldId: 'details', recordId: 'b' })).toBe('off');
  editor.destroy();
});

test('a commit observer sees current formula values, and remote changes invalidate cached plans', () => {
  const state = fixture();
  const editor = createHeadlessBaseBookEditor({ documentState: state });
  const values: unknown[] = [];
  const stop = editor.observations.subscribe(BaseChangesObservation, () =>
    values.push(editor.queries.run(ReadBaseCellQuery, amount)),
  );
  editor.commands.run(SetBaseValueCommand, { ...quantity, value: 0 });
  editor.commands.run(ChangeBaseFieldCommand, {
    tableId: 't',
    fieldId: 'total',
    change: { action: 'update', value: { type: 'formula', name: 'New', formula: '=IF(Field[qty]=0,1,2)' } },
  });
  stop();
  expect(values).toEqual([0, 1]);
  expect(editor.queries.run(ReadBaseDocumentQuery, undefined).tables['t'].records['a'].values['total']).toBeUndefined();
  editor.destroy();
});

const replaceAbs = defineCommand<'base', number, void>('test.base.abs.replace');
const editAbs = defineCommand<'base', void, void>('test.base.abs.recalculate');

function instrument(override = false) {
  const count = jest.fn();
  const parsed = jest.fn();
  const released = jest.fn();
  let remove: (() => void) | undefined;
  let providers: BaseFormulaProviders;

  let functions: IFunctionRegistry;
  let graph: IDependencyGraph;
  let dispose: () => void;
  @Injectable()
  class Probe extends BasePlugin<number> {
    public static readonly symbol = Symbol.for('test.base.probe');
    public constructor() {
      super({ key: new PluginKey('BaseProbe'), state: 0 });
    }
    public static registerServices({ container }: BasePluginServiceContext) {
      providers = container.resolve<BaseFormulaProviders>(BaseFormulaProviders.symbol);
      if (override) {
        providers.register(() => undefined, 20);
        remove = providers.register(() => false, 10);
      }

      graph = container.resolve<IDependencyGraph>(IDependencyGraph.symbol);
      graph.updateCell(4321, []);
      const parser = container.resolve<IFormulaParser>(IFormulaParser.symbol);
      const parse = parser.parse.bind(parser);
      jest.spyOn(parser, 'parse').mockImplementation((source) => {
        parsed(source);
        return parse(source);
      });
      functions = container.resolve<IFunctionRegistry>(IFunctionRegistry.symbol);
      const abs = functions.get('ABS')!;
      functions.register({
        ...abs,
        evaluate(args, context) {
          count();
          return abs.evaluate(args, context);
        },
      });
      const subscribe = functions.subscribe.bind(functions);
      jest.spyOn(functions, 'subscribe').mockImplementation((callback) => {
        const stop = subscribe(callback);
        return () => {
          released();
          stop();
        };
      });
    }
    public configure({ runtime }: BasePluginRuntimeContext) {
      runtime.commands.register(replaceAbs, (value) => {
        dispose = functions.register({ ...functions.get('ABS')!, evaluate: () => value });
      });
      runtime.commands.register(editAbs, () => dispose());
    }
    public apply() {
      return null;
    }
  }
  const state = fixture();
  const table = state.tables['t'];
  table.fields['total'] = { type: 'formula', name: 'Total', formula: '=ABS(Field[qty])' };
  table.fields['summary'] = { type: 'formula', name: 'Summary', formula: '=Field[total]+1' };
  table.fieldOrder.push('extra');
  table.fields['extra'] = { type: 'formula', name: 'Extra', formula: '=ABS(999)' };
  const editor = createHeadlessBaseBookEditor({ documentState: state, plugins: [Probe] });
  const read = (fieldId = 'summary') => editor.queries.run(ReadBaseCellQuery, { ...row, fieldId });
  return {
    editor,
    read,
    count,
    providers: providers!,
    remove: () => remove?.(),
    parsed,
    released,
    graph: graph!,
    functions: functions!,
    disposer: () => dispose,
  };
}

test('queries preserve a borrowed, command-guarded graph and never compile a new schema on read', () => {
  const { editor, read, graph, parsed } = instrument();
  try {
    graph.enforceCommandBoundary(() => false);
    const startup = parsed.mock.calls.length;
    expect(read()).toBe(3);
    expect(graph.getFormulaKeys()).toContain(4321);
    expect(parsed).toHaveBeenCalledTimes(startup);
    expect(() => graph.clear()).toThrow(/command/);
  } finally {
    editor.destroy();
  }
});

test('editor-local function overrides and out-of-order disposal invalidate dependents and unsubscribe on teardown', () => {
  const { editor, read, functions, released, disposer } = instrument();
  try {
    expect(read()).toBe(3);
    editor.commands.run(replaceAbs, 123);
    expect(read()).toBe(124);
    const first = disposer();
    editor.commands.run(replaceAbs, 200);
    expect(read()).toBe(201);
    first();
    expect(read()).toBe(201);

    editor.commands.run(editAbs, undefined);
    expect(read()).toBe(3);
    editor.commands.run(replaceAbs, 87);
    expect(read()).toBe(88);
    disposer()();
    expect(read()).toBe(3);
    expect(() => functions.register({ ...functions.get('ABS')!, evaluate: () => 9 })).toThrow(/command/);
  } finally {
    editor.destroy();
  }
  expect(released).toHaveBeenCalledTimes(1);
});

test('a cell read skips unrelated formulas and retains compiled fields and unaffected records across edits', () => {
  const { editor, count, parsed, read } = instrument();
  try {
    expect(read()).toBe(3);
    expect(count).toHaveBeenCalledTimes(1);
    expect(read('total')).toBe(2);
    expect(read('extra')).toBe(999);
    expect(count).toHaveBeenCalledTimes(2);
    const parses = parsed.mock.calls.length;
    editor.commands.run(SetBaseValueCommand, { ...quantity, recordId: 'b', value: 10 });
    editor.commands.run(SetBaseValueCommand, { ...quantity, fieldId: 'price', value: 1 });
    expect(read()).toBe(3);
    expect(count).toHaveBeenCalledTimes(2);
    editor.commands.run(SetBaseValueCommand, { ...quantity, value: 4 });
    expect(read()).toBe(5);
    expect(count).toHaveBeenCalledTimes(3);
    expect(read('extra')).toBe(999);
    expect(count).toHaveBeenCalledTimes(3);
    expect(parsed).toHaveBeenCalledTimes(parses);
  } finally {
    editor.destroy();
  }
});

test('provider priority preserves false, delegates undefined and routes disposal through commands', () => {
  const { editor, read, providers, remove } = instrument(true);
  try {
    expect(read()).toBe(false);
    expect(() => providers.register(() => 9)).toThrow(/command/);
    remove();
    expect(read()).toBe(3);
  } finally {
    editor.destroy();
  }
});
