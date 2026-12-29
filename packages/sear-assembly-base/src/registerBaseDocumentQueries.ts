import { ReadBaseNavigationSchemaQuery } from './BaseNavigation';
import type { QueryRegistry } from '@searsuite/sear-assembly-commands';
import { isBaseId } from '@searsuite/sear-domain-base';
import { OTClone } from '@searsuite/sear-domain-ot';
import { SearError } from '@searsuite/sear-foundation-error';
import {
  ReadBaseDocumentQuery,
  ReadBaseCellQuery,
  ReadBaseRecordQuery,
  type BaseRecordAddress,
  type BaseCellResult,
} from './BaseCommands';
import type { BaseDocumentPlugin } from './BaseDocumentPlugin';
import type { BaseFieldRegistry } from './BaseFieldRegistry';

/** Keep projections separate from the durable document and its OT preconditions. */
export function registerBaseDocumentQueries(
  owner: BaseDocumentPlugin,
  queries: QueryRegistry,
  fields?: BaseFieldRegistry,
): void {
  function lookup({ tableId, recordId }: BaseRecordAddress) {
    const snapshot = owner.getState();
    const table = isBaseId(tableId) && isBaseId(recordId) ? snapshot.tables[tableId] : undefined;
    const record = table?.records[recordId];
    if (!table || !record) throw new SearError('Unknown Base record.');
    return { snapshot, table, record, tableId, recordId };
  }
  function read({ snapshot, table, record, tableId, recordId }: ReturnType<typeof lookup>, id: string): BaseCellResult {
    const field = table.fields[id];
    const definition = fields?.get(field.type);
    const value = record.values[id] ?? null;
    if (!definition?.read) return value;
    return definition.read(OTClone(field), {
      tableId,
      recordId,
      fieldId: id,
      value: OTClone(value),
      targets: () =>
        Object.values(snapshot.links)
          .filter((link) => link.tableId === tableId && link.recordId === recordId && link.fieldId === id)
          .map((link) => link.targetRecordId)
          .sort(),
    });
  }
  queries.register(ReadBaseNavigationSchemaQuery, () => {
    const { tables, tableOrder } = owner.getState();
    return tableOrder.map((id) => {
      const table = tables[id];
      return {
        id,
        name: table.name,
        views: table.viewOrder.map((key) => {
          const { name, type } = table.views[key];
          return { id: key, name, type };
        }),
      };
    });
  });
  queries.register(ReadBaseDocumentQuery, () => OTClone(owner.getState()));
  queries.register(ReadBaseCellQuery, (address) => {
    const row = lookup(address);
    if (!isBaseId(address.fieldId) || !Object.hasOwn(row.table.fields, address.fieldId))
      throw new SearError('Unknown Base field.');
    return OTClone(read(row, address.fieldId));
  });
  queries.register(ReadBaseRecordQuery, (address) => {
    const row = lookup(address);
    return OTClone(Object.fromEntries(row.table.fieldOrder.map((id) => [id, read(row, id)])));
  });
}
