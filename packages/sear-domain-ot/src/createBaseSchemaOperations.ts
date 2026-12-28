import { baseOrder } from './baseOrder';
import { withoutField, applySchema, isSchemaOperation, type BaseSchemaOperation } from './BaseSchemaOperation';
import { sameBaseData } from './sameBaseData';
import {
  type BaseFieldLookup,
  defaultBaseFields,
  isBaseId,
  type BaseTable,
  type BaseField,
  type BaseView,
  type BaseValue,
  type BaseSnapshot,
} from '@searsuite/sear-domain-base';
import { SearError } from '@searsuite/sear-foundation-error';
import { OTClone } from './BaseOT';
import {
  createBaseOptionOTOperation,
  createBaseValueOTOperation,
  createBaseLinkOTOperation,
  type BaseTableOTOperation as Op,
} from './BaseTableOTOperation';

type Change<T> =
  | { action: 'insert'; before?: string; value: T }
  | { action: 'move'; before?: string }
  | { action: 'delete' }
  | { action: 'update'; value: T };

function requireItem(valid: boolean): void {
  if (!valid) throw new SearError('Invalid Base schema change.');
}

function order(
  p: Extract<BaseSchemaOperation, { action: 'schemaOrder' }>['p'],
  ids: string[],
  itemId: string,
  change: Change<unknown> | { action: 'update'; name: string },
): Op[] {
  requireItem(isBaseId(itemId) && ids.includes(itemId) !== (change.action === 'insert'));
  if (change.action === 'update') return [];
  const value = baseOrder(ids, itemId, change);
  return [{ action: 'schemaOrder', p, itemId, prev: [...ids], value }];
}

function lookup(snapshot: BaseSnapshot, id: string): BaseTable {
  requireItem(isBaseId(id) && Object.hasOwn(snapshot.tables, id));
  return snapshot.tables[id];
}

export function createBaseViewOTOperations(
  snapshot: BaseSnapshot,
  tableId: string,
  id: string,
  change: Change<BaseView>,
): Op[] {
  const table = lookup(snapshot, tableId);
  const result = order(['tables', tableId, 'viewOrder'], table.viewOrder, id, change);
  if (change.action !== 'move')
    result.unshift({
      action: 'view',
      p: ['tables', tableId, 'views', id],
      prev: OTClone(table.views[id] ?? null),
      value: change.action === 'delete' ? null : OTClone(change.value),
    });
  return result;
}

export function createBasePrimaryFieldOTOperation(snapshot: BaseSnapshot, tableId: string, id: string): Op {
  const table = lookup(snapshot, tableId);
  requireItem(table.fieldOrder.includes(id));
  return { action: 'primaryField', p: ['tables', tableId, 'primaryFieldId'], prev: table.primaryFieldId, value: id };
}

export function createBaseFieldOTOperations(
  snapshot: BaseSnapshot,
  tableId: string,
  id: string,
  change: Change<BaseField> & { replacementPrimaryFieldId?: string },
  fields: BaseFieldLookup = defaultBaseFields,
): Op[] {
  const table = lookup(snapshot, tableId);
  const result = order(['tables', tableId, 'fieldOrder'], table.fieldOrder, id, change);
  if (change.action === 'move') return result;
  const prev = table.fields[id] ?? null;
  const value = change.action === 'delete' ? null : change.value;
  const cells: Record<string, BaseValue> = {};
  // Let the field own option identity while OT retains per-option concurrency.
  if (prev && value && prev.type === value.type) {
    const rules = fields(value.type);
    if (rules?.hasOption) {
      for (const [rowId, row] of Object.entries(table.records)) {
        const selected = row.values[id];
        if (Array.isArray(selected) && rules.multiOption) {
          for (const option of selected)
            if (!rules.hasOption(value, option))
              result.push(createBaseOptionOTOperation(tableId, rowId, id, option, false));
        } else if (typeof selected === 'string' && !rules.hasOption(value, selected)) {
          result.push(createBaseValueOTOperation(tableId, rowId, id, selected, null));
        }
      }
    }
  }
  if (!value) {
    if (id === table.primaryFieldId) {
      const replacement = change.replacementPrimaryFieldId;
      if (!replacement || replacement === id) throw new SearError('Choose a replacement primary field.');
      result.push(createBasePrimaryFieldOTOperation(snapshot, tableId, replacement));
    }
    for (const [recordId, record] of Object.entries(table.records)) {
      if (Object.hasOwn(record.values, id)) cells[recordId] = record.values[id];
    }
    for (const [viewId, view] of Object.entries(table.views)) {
      const cleaned = withoutField(view, id);
      if (!sameBaseData(cleaned, view))
        result.push(...createBaseViewOTOperations(snapshot, tableId, viewId, { action: 'update', value: cleaned }));
    }
  }
  const target = prev && fields(prev.type)?.target?.(prev);
  if (target && (!value || fields(value.type)?.target?.(value) !== target)) {
    for (const link of Object.values(snapshot.links)) {
      if (link.tableId === tableId && link.fieldId === id) result.push(createBaseLinkOTOperation(link, false));
    }
  }
  result.push(OTClone({ action: 'field', p: ['tables', tableId, 'fields', id], prev, value, cells }));
  return result;
}

export function createBaseTableOTOperations(
  snapshot: BaseSnapshot,
  id: string,
  change: Exclude<Change<BaseTable>, { action: 'update' }> | { action: 'update'; name: string },
  fields: BaseFieldLookup = defaultBaseFields,
): Op[] {
  const result = order(['tableOrder'], snapshot.tableOrder, id, change);
  if (change.action === 'move') return result;
  if (change.action === 'update')
    return [{ action: 'tableName', p: ['tables', id, 'name'], prev: lookup(snapshot, id).name, value: change.name }];
  if (change.action === 'delete') {
    // Incoming relation fields would otherwise point at a missing table.
    for (const [source, table] of Object.entries(snapshot.tables)) {
      if (source === id) continue;
      let current = snapshot;
      for (const [fieldId, field] of Object.entries(table.fields)) {
        if (fields(field.type)?.target?.(field) !== id) continue;
        const replacement = table.fieldOrder.find((key) => {
          const candidate = table.fields[key];
          return fields(candidate.type)?.target?.(candidate) !== id;
        });
        if (!replacement) throw new SearError('Cannot remove the last field of a referencing table.');
        const cleanup = createBaseFieldOTOperations(
          current,
          source,
          fieldId,
          {
            action: 'delete',
            replacementPrimaryFieldId: replacement,
          },
          fields,
        );
        result.push(...cleanup);
        if (current === snapshot) current = OTClone(snapshot);
        for (const op of cleanup) applySchemaCleanup(current, op);
      }
    }
    for (const link of Object.values(snapshot.links))
      if (link.tableId === id) result.push(createBaseLinkOTOperation(link, false));
  }
  result.push({
    action: 'table',
    p: ['tables', id],
    prev: OTClone(snapshot.tables[id] ?? null),
    value: change.action === 'insert' ? OTClone(change.value) : null,
  });
  return result;
}

function applySchemaCleanup(snapshot: BaseSnapshot, op: Op): void {
  if (op.action === 'setLink') delete snapshot.links[op.p[1]];
  else if (isSchemaOperation(op)) applySchema(snapshot, op);
}
