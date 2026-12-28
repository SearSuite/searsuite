import { createBaseSnapshot, type BaseSnapshot, type BaseView, type BaseTable } from '@searsuite/sear-domain-base';
import {
  BaseTableOT as OT,
  BaseTableTransactionOT as codec,
  createBaseViewOTOperations as view,
  createBaseFieldOTOperations as field,
  createBaseTableOTOperations as table,
  createBasePrimaryFieldOTOperation as primary,
  createBaseValueOTOperation as write,
  createBaseLinkOTOperation as link,
  OTTransformPriority as Priority,
  type BaseTableOTOperation as Op,
} from '../src';

const grid: BaseView = {
  name: 'All',
  type: 'grid',
  visibleFieldIds: ['title', 'count'],
  groupFieldId: 'count',
  sort: [{ fieldId: 'count', direction: 'desc' }],
};
const projects: BaseTable = {
  name: 'Projects',
  primaryFieldId: 'title',
  fields: { title: { name: 'Title', type: 'text' }, count: { name: 'Count', type: 'number' } },
  fieldOrder: ['title', 'count'],
  records: { a: { values: { title: 'A', count: 0 } } },
  recordOrder: ['a'],
  views: { grid },
  viewOrder: ['grid'],
};
function fixture() {
  return OT.apply(createBaseSnapshot(), table(createBaseSnapshot(), 't', { action: 'insert', value: projects }));
}
function roundTrip(snapshot: BaseSnapshot, ops: Op[]) {
  const decoded = codec.decode(JSON.parse(JSON.stringify(codec.encode(ops))));
  const after = OT.apply(snapshot, decoded);
  expect(OT.apply(after, OT.invert(decoded))).toEqual(snapshot);
  return after;
}
function converge(snapshot: BaseSnapshot, a: Op[], b: Op[]) {
  const left = OT.transform(a, b, Priority.LEFT);
  const right = OT.transform(b, a, Priority.RIGHT);
  const result = roundTrip(OT.apply(snapshot, b), left);
  expect(roundTrip(OT.apply(snapshot, a), right)).toEqual(result);
  return result;
}

test('insert, rename, move and delete tables with their contents', () => {
  const first = fixture();
  const second = roundTrip(first, table(first, 'u', { action: 'insert', value: projects, before: 't' }));
  const moved = roundTrip(second, table(second, 'u', { action: 'move' }));
  expect(moved.tableOrder).toEqual(['t', 'u']);
  const renamed = roundTrip(moved, table(moved, 'u', { action: 'update', name: 'Tasks' }));
  expect(renamed.tables['u'].name).toBe('Tasks');
  expect(roundTrip(renamed, table(renamed, 'u', { action: 'delete' }))).toEqual(first);
});

test('delete a primary field with its sparse values and dependent view settings', () => {
  const s = fixture();
  expect(() => field(s, 't', 'title', { action: 'delete' })).toThrow();
  const after = roundTrip(s, field(s, 't', 'count', { action: 'delete' }));
  expect(after.tables['t'].views['grid']).toEqual({ name: 'All', type: 'grid', visibleFieldIds: ['title'], sort: [] });
  expect(after.tables['t'].records['a'].values).toEqual({ title: 'A' });
  const changed = roundTrip(s, [primary(s, 't', 'count')]);
  const result = roundTrip(
    changed,
    field(changed, 't', 'count', { action: 'delete', replacementPrimaryFieldId: 'title' }),
  );
  expect(result.tables['t'].primaryFieldId).toBe('title');
});

test('field options, their order and retired selections round trip', () => {
  const s = fixture();
  const added = roundTrip(
    s,
    field(s, 't', 'tags', {
      action: 'insert',
      before: 'count',
      value: {
        name: 'Tags',
        type: 'multiSelect',
        options: { a: { name: 'A' }, b: { name: 'B' } },
        optionOrder: ['b', 'a'],
      },
    }),
  );
  added.tables['t'].records['a'].values['tags'] = ['a', 'b'];
  const moved = roundTrip(added, field(added, 't', 'tags', { action: 'move' }));
  expect(moved.tables['t'].fieldOrder).toEqual(['title', 'count', 'tags']);
  const updated = roundTrip(
    moved,
    field(moved, 't', 'tags', {
      action: 'update',
      value: { name: 'Labels', type: 'multiSelect', options: { a: { name: 'First' } }, optionOrder: ['a'] },
    }),
  );
  expect(updated.tables['t'].records['a'].values['tags']).toEqual(['a']);
});

test('view positioning is independent of sorting and grouping in a view', () => {
  const s = fixture();
  const added = roundTrip(s, view(s, 't', 'k', { action: 'insert', value: { ...grid, type: 'kanban' } }));
  const moved = roundTrip(added, view(added, 't', 'k', { action: 'move', before: 'grid' }));
  expect(moved.tables['t'].viewOrder).toEqual(['k', 'grid']);
  const edited = roundTrip(
    moved,
    view(moved, 't', 'k', {
      action: 'update',
      value: {
        ...grid,
        name: 'Sorted',
        visibleFieldIds: ['count', 'title'],
        sort: [{ fieldId: 'title', direction: 'asc' }],
      },
    }),
  );
  expect(edited.tables['t'].views['k'].name).toBe('Sorted');
  expect(roundTrip(edited, view(edited, 't', 'k', { action: 'delete' }))).toEqual(s);
});

test('deleting a target table cleans up incoming relation columns and links reversibly', () => {
  const s = fixture();
  const target = OT.apply(s, table(s, 'u', { action: 'insert', value: projects }));
  const source = OT.apply(
    target,
    field(target, 't', 'ref', { action: 'insert', value: { name: 'Related', type: 'relation', targetTableId: 'u' } }),
  );
  const linked = OT.apply(source, [
    link({ tableId: 't', recordId: 'a', fieldId: 'ref', targetTableId: 'u', targetRecordId: 'a' }, true),
  ]);
  expect(roundTrip(linked, table(linked, 'u', { action: 'delete' }))).toEqual(s);
});

test('concurrent schema inserts, deletes and cell changes converge', () => {
  const s = fixture();
  const insert = (id: string) =>
    field(s, 't', id, { action: 'insert', before: 'count', value: { name: id, type: 'number' } });
  expect(converge(s, insert('x'), insert('y')).tables['t'].fieldOrder).toEqual(['title', 'x', 'y', 'count']);
  const edit = write('t', 'a', 'count', 0, 2);
  expect(converge(s, field(s, 't', 'count', { action: 'delete' }), [edit]).tables['t'].records['a'].values).toEqual({
    title: 'A',
  });
  expect(converge(s, table(s, 't', { action: 'delete' }), [edit])).toEqual(createBaseSnapshot());
  expect(
    converge(
      s,
      view(s, 't', 'grid', { action: 'update', value: { ...grid, name: 'A' } }),
      view(s, 't', 'grid', { action: 'update', value: { ...grid, name: 'B' } }),
    ).tables['t'].views['grid'].name,
  ).toBe('A');
});

test('reject invalid schema paths, stale metadata and dangling references atomically', () => {
  const s = fixture();
  const ops = table(s, 't', { action: 'update', name: 'Changed' });
  expect(() => codec.decode([{ ...ops[0], p: ['tables', '__proto__', 'name'] }])).toThrow();
  expect(() => OT.apply(s, OT.compose(ops, ops))).toThrow();
  expect(() =>
    OT.apply(s, view(s, 't', 'grid', { action: 'update', value: { ...grid, groupFieldId: 'missing' } })),
  ).toThrow();
  expect(() =>
    OT.apply(s, field(s, 't', 'title', { action: 'update', value: { name: 'Title', type: 'number' } })),
  ).toThrow();
  expect(s).toEqual(fixture());
});

test('concurrent view rename and sorting preserve both settings', () => {
  const s = fixture();
  const rename = view(s, 't', 'grid', { action: 'update', value: { ...grid, name: 'New' } });
  const sort = view(s, 't', 'grid', { action: 'update', value: { ...grid, sort: [] } });
  expect(converge(s, rename, sort).tables['t'].views['grid']).toEqual({ ...grid, name: 'New', sort: [] });
  expect(converge(s, rename, field(s, 't', 'count', { action: 'delete' })).tables['t'].views['grid']).toEqual({
    name: 'New',
    type: 'grid',
    visibleFieldIds: ['title'],
    sort: [],
  });
});

test('removing a relation wins over concurrent edge creation and preserves undo', () => {
  const s = fixture();
  const withField = OT.apply(
    s,
    field(s, 't', 'ref', { action: 'insert', value: { name: 'Related', type: 'relation', targetTableId: 't' } }),
  );
  const edge = link({ tableId: 't', recordId: 'a', fieldId: 'ref', targetTableId: 't', targetRecordId: 'a' }, true);
  expect(converge(withField, [edge], field(withField, 't', 'ref', { action: 'delete' }))).toEqual(s);
});

test('concurrent move and delete of the same field agree on deletion', () => {
  const s = fixture();
  expect(
    converge(
      s,
      field(s, 't', 'count', { action: 'move', before: 'title' }),
      field(s, 't', 'count', { action: 'delete' }),
    ).tables['t'].fieldOrder,
  ).toEqual(['title']);
});

test('a concurrent new view cannot restore a deleted column reference', () => {
  const s = fixture();
  const result = converge(
    s,
    field(s, 't', 'count', { action: 'delete' }),
    view(s, 't', 'new', { action: 'insert', value: grid }),
  );
  expect(result.tables['t'].views['new']).toEqual({ ...result.tables['t'].views['grid'] });
});

test('formula field schema round trips through codec, edit, inversion and concurrent cell writes', () => {
  const state = fixture();
  const add = field(state, 't', 'price', {
    action: 'insert',
    value: { name: 'Price', type: 'formula', formula: '=Field[count]*2' },
  });
  const withPrice = roundTrip(state, add);
  const update = field(withPrice, 't', 'price', {
    action: 'update',
    value: { name: 'Price', type: 'formula', formula: '=Field[count]*3' },
  });
  const result = converge(withPrice, update, [write('t', 'a', 'count', 0, 4)]);
  expect(result.tables['t'].fields['price']).toEqual({ type: 'formula', name: 'Price', formula: '=Field[count]*3' });
  expect(result.tables['t'].records['a'].values).toEqual({ title: 'A', count: 4 });
  expect(
    roundTrip(result, field(result, 't', 'price', { action: 'delete' })).tables['t'].fields['price'],
  ).toBeUndefined();
  expect(() => OT.apply(result, [write('t', 'a', 'price', null, 12)])).toThrow();
});

test('malformed formula envelopes are rejected by schema decode and snapshot validation', () => {
  const state = fixture();
  for (const formula of ['', 'qty * 10', '=   ']) {
    const ops = field(state, 't', 'bad', { action: 'insert', value: { name: 'Bad', type: 'formula', formula } });
    expect(() => codec.decode(ops)).toThrow();
    expect(() => OT.apply(state, ops)).toThrow();
  }
});
