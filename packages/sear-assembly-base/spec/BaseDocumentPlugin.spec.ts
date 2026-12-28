import { PluginManager } from '@searsuite/sear-assembly-plugin';
import { createBaseSnapshot } from '@searsuite/sear-domain-base';
import { BaseTableTransactionOT, createBaseTableOTOperations } from '@searsuite/sear-domain-ot';
import { createTransaction } from '@searsuite/sear-domain-transaction';
import { BaseDocumentPlugin } from '../src';

test('document owner validates startup state and registers versioned OT with the plugin manager', () => {
  const state = createBaseSnapshot();
  expect(() => new BaseDocumentPlugin({ ...state, tableOrder: ['missing'] })).toThrow();
  const owner = new BaseDocumentPlugin(state);
  const manager = new PluginManager();
  manager.registerPlugin(owner);
  expect(manager.getCollaborativeTransactionPlugin('base.document')).toBe(owner);
  const { contribution } = manager.getDocumentStateContributions()[0]!;
  expect(contribution.key).toBe('base.document');
  const captured = contribution.capture(owner.getState())!;
  const encoded = contribution.codec.serialize(captured);
  const restored = contribution.codec.deserialize(JSON.parse(JSON.stringify(encoded)), 'base.document');
  expect(restored).toEqual(captured);
  expect(restored).not.toBe(captured);
  expect(() => contribution.codec.deserialize({ ...state, tableOrder: ['unknown'] }, 'base.document')).toThrow();

  const operations = createBaseTableOTOperations(state, 'tasks', {
    action: 'insert',
    value: {
      name: 'Tasks',
      primaryFieldId: 'name',
      fieldOrder: ['name'],
      fields: { name: { name: 'Name', type: 'text' } },
      views: {},
      viewOrder: [],
      records: {},
      recordOrder: [],
    },
  });
  const tx = createTransaction(owner.key, operations);
  expect(manager.getTransactionOTContribution(tx)?.definition).toBe(BaseTableTransactionOT);
  const next = owner.apply(state, tx)!;
  expect(next.tableOrder).toEqual(['tasks']);
  expect(owner.getState()).toEqual(createBaseSnapshot());
  expect(owner.apply(next, manager.invertTransaction(tx)!)).toEqual(state);
  expect(owner.apply(state, createTransaction(owner.key, []))).toBeNull();
  manager.clearPlugins();
  expect(manager.getCollaborativeTransactionPlugin('base.document')).toBeUndefined();
  expect(manager.getDocumentStateContributions()).toEqual([]);
  expect(manager.getTransactionOTContribution(tx)).toBeUndefined();
});
