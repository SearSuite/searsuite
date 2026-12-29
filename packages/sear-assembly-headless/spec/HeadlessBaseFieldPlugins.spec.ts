import { BaseCommandBus } from '@searsuite/sear-assembly-base-kernel';
import { IFunctionRegistry } from '@searsuite/sear-domain-formula-engine';
import { defineCommand } from '@searsuite/sear-foundation-common';
import {
  createBaseFieldPlugin,
  createBaseContributionPlugin,
  BaseFieldRegistry,
  ChangeBaseFieldCommand,
  ReadBaseCellQuery,
  ReadBaseDocumentQuery,
  ReadBaseRecordQuery,
  SetBaseValueCommand,
} from '@searsuite/sear-assembly-base';
import { createBaseFormulaFunctionPlugin } from '@searsuite/sear-assembly-base-kernel';
import { createBaseSnapshot, isBaseFormula } from '@searsuite/sear-domain-base';
import { createBaseValueOTOperation } from '@searsuite/sear-domain-ot';
import { createHeadlessBaseBookEditor } from '../src';
import { createTestChannel } from './createTestChannel';

declare module '@searsuite/sear-domain-base' {
  interface BaseFieldTypes {
    scaled: { factor: number };
    derived: { source: string };
  }
}

const Scaled = createBaseFieldPlugin({
  type: 'scaled',
  validate: (field) => Number.isFinite(field.factor) && field.factor > 0,
  accepts: (_, value) => Number.isInteger(value) && Number(value) >= 0,
  toFormulaValue: (field, value) => Number(value) * field.factor,
  read: (field, { value }) => (value === null ? null : String(value) + ' × ' + field.factor),
});

const Bonus = createBaseFormulaFunctionPlugin({ name: 'BONUS', evaluate: () => 7 });
const plugins = [Scaled, Bonus];

const address = { tableId: 't', recordId: 'a', fieldId: 'qty' };
const total = { ...address, fieldId: 'total' };
function custom() {
  const doc = createBaseSnapshot();
  doc.tableOrder = ['t'];
  doc.tables['t'] = {
    name: 'Orders',
    primaryFieldId: 'qty',
    fields: {
      qty: { type: 'scaled', name: 'Quantity', factor: 10 },
      price: { name: 'Price', type: 'number' },
      total: { type: 'formula', name: 'Total', formula: '=BONUS()+Field[qty]' },
    },
    fieldOrder: ['qty', 'price', 'total'],
    records: { a: { values: { qty: 2, price: 5.555 } }, b: { values: { qty: 1, price: 2 } } },
    recordOrder: ['a', 'b'],
    views: {},
    viewOrder: [],
  };

  return doc;
}

test('field and function plugins validate before startup, convert formula inputs and leave snapshots portable', () => {
  const documentState = custom();
  expect(() => createHeadlessBaseBookEditor({ documentState })).toThrow();
  const editor = createHeadlessBaseBookEditor({ documentState, plugins });
  try {
    expect(editor.queries.run(ReadBaseCellQuery, address)).toBe('2 × 10');
    expect(editor.queries.run(ReadBaseCellQuery, total)).toBe(27);
    expect(() => editor.commands.run(SetBaseValueCommand, { ...address, value: -1 })).toThrow();
    expect(editor.queries.run(ReadBaseCellQuery, total)).toBe(27);
    editor.commands.run(SetBaseValueCommand, { ...address, value: 4 });
    expect(editor.queries.run(ReadBaseRecordQuery, address)).toMatchObject({ qty: '4 × 10', total: 47 });
    const saved = editor.queries.run(ReadBaseDocumentQuery, undefined);
    expect(saved.tables['t'].records['a'].values).toEqual({ qty: 4, price: 5.555 });
    const next = createHeadlessBaseBookEditor({ documentState: JSON.parse(JSON.stringify(saved)), plugins });
    try {
      expect(next.queries.run(ReadBaseCellQuery, total)).toBe(47);
    } finally {
      next.destroy();
    }
  } finally {
    editor.destroy();
  }
});

test('editor-local contracts reject duplicates, invalid settings and missing functions', () => {
  const doc = custom();
  const duplicate = createBaseFieldPlugin({ type: 'scaled', accepts: () => true });
  expect(() => createHeadlessBaseBookEditor({ documentState: doc, plugins: [Scaled, duplicate] })).toThrow(/Duplicate/);
  const invalid = custom();
  invalid.tables['t'].fields['qty'] = { type: 'scaled', name: 'Quantity', factor: 0 };
  expect(() => createHeadlessBaseBookEditor({ documentState: invalid, plugins })).toThrow();
  const editor = createHeadlessBaseBookEditor({ documentState: doc, plugins: [Scaled] });
  try {
    expect(editor.queries.run(ReadBaseCellQuery, total)).toMatchObject({ code: '#NAME?' });
    expect(() =>
      editor.commands.run(ChangeBaseFieldCommand, {
        tableId: 't',
        fieldId: 'qty',
        change: { action: 'update', value: { type: 'scaled', name: 'Bad', factor: 0 } },
      }),
    ).toThrow();
    expect(editor.queries.run(ReadBaseCellQuery, address)).toBe('2 × 10');
  } finally {
    editor.destroy();
  }
});

test('remote custom values and configuration are validated atomically before recalculation', () => {
  const local = createTestChannel('base.document');
  const remote = createTestChannel('base.document');
  const left = createHeadlessBaseBookEditor({ documentState: custom(), plugins, collaboration: local });
  const right = createHeadlessBaseBookEditor({ documentState: custom(), plugins, collaboration: remote });
  const read = () => right.queries.run(ReadBaseCellQuery, total);
  try {
    expect(read()).toBe(27);
    left.commands.run(ChangeBaseFieldCommand, {
      tableId: 't',
      fieldId: 'qty',
      change: { action: 'update', value: { type: 'scaled', name: 'Quantity', factor: 3 } },
    });
    remote.receive(local.submitLocal.mock.calls[0]![1]);
    expect(read()).toBe(13);
    expect(() =>
      remote.receive([
        createBaseValueOTOperation('t', 'a', 'qty', 2, 3),
        createBaseValueOTOperation('t', 'a', 'qty', 3, -1),
      ]),
    ).toThrow();
    expect(read()).toBe(13);
    left.commands.run(SetBaseValueCommand, { ...address, value: 5 });
    remote.receive(local.submitLocal.mock.calls[1]![1]);
    expect(read()).toBe(22);
    expect(remote.submitLocal).not.toHaveBeenCalled();
  } finally {
    left.destroy();
    right.destroy();
  }
});

test('computed extensions delegate to the shared dependency plan and retained field registration closes before queries', () => {
  let retained!: BaseFieldRegistry;
  const Capture = createBaseContributionPlugin('ProbeFields', ({ container }) => {
    retained = container.resolve<BaseFieldRegistry>(BaseFieldRegistry.symbol);
  });
  const Derived = createBaseFieldPlugin({
    type: 'derived',
    validate: (field) => isBaseFormula(field.source),
    expression: (field) => field.source,
  });
  const doc = custom();
  const table = doc.tables['t'];
  table.fields['total'] = { type: 'derived', name: 'Derived', source: '=Field[qty]+BONUS()' };
  const editor = createHeadlessBaseBookEditor({ documentState: doc, plugins: [...plugins, Derived, Capture] });
  try {
    expect(editor.queries.run(ReadBaseCellQuery, total)).toBe(27);
    expect(() => retained.register({ type: 'scaled', accepts: () => true })).toThrow(/closed/);
    expect(() => editor.commands.run(SetBaseValueCommand, { ...total, value: 99 })).toThrow();
    editor.commands.run(SetBaseValueCommand, { ...address, value: 3 });
    expect(editor.queries.run(ReadBaseCellQuery, total)).toBe(37);
    expect(editor.queries.run(ReadBaseDocumentQuery, undefined).tables['t'].records['a'].values).not.toHaveProperty(
      'total',
    );
  } finally {
    editor.destroy();
  }
});

test('a missing plugin function rebinds nested calls on registration, disposal and a second disposal', () => {
  const doc = custom();
  const table = doc.tables['t'];
  table.fields['total'] = { type: 'formula', name: 'Total', formula: '=ROUND(BONUS(),0)+Field[qty]' };
  const add = defineCommand<'base', void, void>('test.base.addBonus');
  let off!: () => void;
  const Register = createBaseContributionPlugin('LateRegistration', ({ container }) => {
    const registry = container.resolve<IFunctionRegistry>(IFunctionRegistry.symbol);
    const commands = container.resolve<BaseCommandBus>(BaseCommandBus.symbol);
    commands.register(add, () => {
      off = registry.register({ name: 'BONUS', evaluate: () => 4 });
    });
  });
  const editor = createHeadlessBaseBookEditor({ documentState: doc, plugins: [Scaled, Register] });
  const read = () => editor.queries.run(ReadBaseCellQuery, total);
  try {
    expect(read()).toMatchObject({ code: '#NAME?' });
    editor.commands.run(add, undefined);
    expect(read()).toBe(24);
    off();
    off();
    expect(read()).toMatchObject({ code: '#NAME?' });
  } finally {
    editor.destroy();
  }
});
