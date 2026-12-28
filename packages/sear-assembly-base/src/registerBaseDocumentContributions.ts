import {
  OTClone,
  type BaseTableOTOperation,
  createBaseTableOTOperations,
  createBaseFieldOTOperations,
  createBaseRecordOTOperations,
  createBaseViewOTOperations,
  createBasePrimaryFieldOTOperation,
  createBaseOptionOTOperation,
  createBaseValueOTOperation,
  createBaseLinkOTOperation,
} from '@searsuite/sear-domain-ot';
import { baseLinkId, isBaseId } from '@searsuite/sear-domain-base';
import { createTransaction, TRANSACTION_ORIGIN_META_KEY, TransactionOrigin } from '@searsuite/sear-domain-transaction';
import { SearError } from '@searsuite/sear-foundation-error';
import {
  ChangeBaseTableCommand,
  ChangeBaseFieldCommand,
  ChangeBaseRecordCommand,
  ChangeBaseViewCommand,
  SetBasePrimaryFieldCommand,
  SetBaseLinkCommand,
  SetBaseOptionCommand,
  SetBaseValueCommand,
  BaseDocumentObservation,
  BaseChangesObservation,
} from './BaseCommands';
import type { BaseDocumentPlugin } from './BaseDocumentPlugin';
import type { BasePluginRuntime } from './BasePlugin';

/** Registers document commands and post-commit observations on the Base owner. */
export function registerBaseDocumentContributions(owner: BaseDocumentPlugin, host: BasePluginRuntime): void {
  const { commands, observations } = host;
  const commit = (ops: BaseTableOTOperation[]) => {
    if (ops.length) host.commit(createTransaction(owner.key, ops));
  };
  commands.register(ChangeBaseTableCommand, ({ tableId, change }) =>
    commit(createBaseTableOTOperations(owner.getState(), tableId, change, owner.fieldLookup)),
  );
  commands.register(ChangeBaseFieldCommand, ({ tableId, fieldId, change }) =>
    commit(createBaseFieldOTOperations(owner.getState(), tableId, fieldId, change, owner.fieldLookup)),
  );
  commands.register(ChangeBaseViewCommand, ({ tableId, viewId, change }) =>
    commit(createBaseViewOTOperations(owner.getState(), tableId, viewId, change)),
  );
  commands.register(ChangeBaseRecordCommand, ({ tableId, recordId, change }) =>
    commit(createBaseRecordOTOperations(owner.getState(), tableId, recordId, change)),
  );
  commands.register(SetBasePrimaryFieldCommand, ({ tableId, fieldId }) =>
    commit([createBasePrimaryFieldOTOperation(owner.getState(), tableId, fieldId)]),
  );
  function read(tableId: string, recordId: string, fieldId: string, option?: string) {
    if (![tableId, recordId, fieldId].every(isBaseId)) throw new SearError('Invalid Base cell address.');
    const table = owner.getState().tables[tableId];
    const field = table?.fields[fieldId];
    const definition = field && owner.fieldLookup(field.type);
    if (
      !definition?.accepts ||
      !!definition.multiOption !== (option !== undefined) ||
      (option !== undefined && !definition.hasOption?.(field, option))
    )
      throw new SearError('Unknown or read-only Base field.');
    const row = table.records[recordId];
    if (!row) throw new SearError('Unknown Base record.');
    return row.values[fieldId] ?? null;
  }
  commands.register(SetBaseValueCommand, ({ tableId, recordId, fieldId, value }) => {
    const prev = read(tableId, recordId, fieldId);
    if (prev === value) return;
    commit([createBaseValueOTOperation(tableId, recordId, fieldId, prev, value)]);
  });
  commands.register(SetBaseOptionCommand, ({ tableId, recordId, fieldId, optionId, selected }) => {
    const prev = read(tableId, recordId, fieldId, optionId);
    if ((Array.isArray(prev) && prev.includes(optionId)) !== selected)
      commit([createBaseOptionOTOperation(tableId, recordId, fieldId, optionId, selected)]);
  });
  commands.register(SetBaseLinkCommand, ({ link, linked }) => {
    if (Object.hasOwn(owner.getState().links, baseLinkId(link)) !== linked)
      commit([createBaseLinkOTOperation(link, linked)]);
  });
  observations.register(BaseDocumentObservation, {
    getSnapshot: () => OTClone(owner.getState()),
    subscribe: (listener) => host.subscribeOwner(owner.key, () => listener(OTClone(owner.getState()))),
  });
  observations.register(BaseChangesObservation, {
    subscribe: (listener) =>
      host.subscribeOwner(owner.key, ({ revision, transactions }) => {
        for (const transaction of transactions) {
          if (transaction.pluginKey.key !== owner.key.key) continue;
          listener({
            revision,
            origin: transaction.getMeta<TransactionOrigin>(TRANSACTION_ORIGIN_META_KEY) ?? TransactionOrigin.Local,
            operations: transaction.operations as BaseTableOTOperation[],
          });
        }
      }),
  });
}
