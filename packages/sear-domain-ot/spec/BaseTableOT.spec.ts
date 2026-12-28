import { createBaseSnapshot, validateBaseSnapshot, type BaseLink } from '@searsuite/sear-domain-base';
import {
  BaseTableOT as OT,
  BaseOT,
  BaseTableTransactionOT,
  createBuiltinTransactionOTRegistry,
  OTTransformPriority,
  createBaseValueOTOperation as set,
  createBaseRecordOTOperations as row,
  createBaseOptionOTOperation as option,
  createBaseLinkOTOperation as link,
  type BaseTableOTOperation as Op,
} from '../src';

function fixture() {
  const snapshot = createBaseSnapshot();
  snapshot.tableOrder = ['t'];
  snapshot.tables['t'] = {
    name: 'Projects',
    primaryFieldId: 'title',
    fieldOrder: ['title', 'tags', 'related'],
    fields: {
      title: { type: 'text', name: 'Title' },
      tags: {
        type: 'multiSelect',
        name: 'Tags',
        options: { a: { name: 'A' }, b: { name: 'B' } },
        optionOrder: ['a', 'b'],
      },
      related: { type: 'relation', name: 'Related', targetTableId: 't' },
    },
    recordOrder: ['x', 'y', 'z'],
    records: { x: { values: { title: 'old' } }, y: { values: {} }, z: { values: {} } },
    views: {},
    viewOrder: [],
  };
  return snapshot;
}
const edge: BaseLink = { tableId: 't', recordId: 'x', fieldId: 'related', targetTableId: 't', targetRecordId: 'y' };
const write = set('t', 'x', 'title', 'old', 'new');
const initial = fixture();

function converge(first: Op[], second: Op[]) {
  const registry = createBuiltinTransactionOTRegistry();
  const pair = registry.transformPair(
    BaseTableTransactionOT,
    first,
    BaseTableTransactionOT,
    second,
    OTTransformPriority.LEFT,
  );
  const a = OT.apply(initial, first);
  const b = OT.apply(initial, second);
  const result = OT.apply(a, pair.right);
  expect(result).toEqual(OT.apply(b, pair.left));
  expect(OT.apply(result, OT.invert(pair.left))).toEqual(b);
  expect(OT.apply(result, OT.invert(pair.right))).toEqual(a);
  return result;
}

test('versioned Base payloads round trip and reject invalid paths', () => {
  expect(new OT()).toBeInstanceOf(BaseOT);
  expect(BaseTableTransactionOT.decode(BaseTableTransactionOT.encode([write]))).toEqual([write]);
  expect(() => BaseTableTransactionOT.decode([{ ...write, p: ['tables', '__proto__'] }])).toThrow();
  validateBaseSnapshot(JSON.parse(JSON.stringify(initial)));
});

test('batch validation is atomic and composition is reversible', () => {
  const batch = OT.compose([write], [link(edge, true)]);
  expect(OT.apply(OT.apply(initial, batch), OT.invert(batch))).toEqual(initial);
  expect(() => OT.apply(initial, [write, write])).toThrow();
  expect(() => OT.apply(initial, [link({ ...edge, targetRecordId: 'missing' }, true)])).toThrow();
  expect(initial).toEqual(fixture());
});

test('concurrent scalar writes rebase the winning precondition', () => {
  expect(converge([write], [set('t', 'x', 'title', 'old', 'other')]).tables['t'].records['x'].values['title']).toBe(
    'new',
  );
});

test('independent options merge and duplicate edges collapse', () => {
  const result = converge(
    [option('t', 'x', 'tags', 'b', true), link(edge, true)],
    [option('t', 'x', 'tags', 'a', true), link(edge, true)],
  );
  expect(result.tables['t'].records['x'].values['tags']).toEqual(['a', 'b']);
  expect(Object.keys(result.links)).toHaveLength(1);
});

test('delete rebases old values and incoming or outgoing links', () => {
  for (const id of ['x', 'y']) {
    const result = converge(row(initial, 't', id, { action: 'delete' }), [write, link(edge, true)]);
    expect(result.links).toEqual({});
    expect(result.tables['t'].records[id]).toBeUndefined();
  }
});

test('insertions at one anchor and moves against deletion converge', () => {
  const insert = (id: string) => row(initial, 't', id, { action: 'insert', record: { values: {} }, before: 'y' });
  expect(converge(insert('m'), insert('n')).tables['t'].recordOrder).toEqual(['x', 'm', 'n', 'y', 'z']);
  expect(
    converge(row(initial, 't', 'x', { action: 'move' }), row(initial, 't', 'x', { action: 'delete' })).tables['t']
      .recordOrder,
  ).toEqual(['y', 'z']);
});
