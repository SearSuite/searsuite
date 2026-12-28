import { OTClone } from './BaseOT';
import {
  defaultBaseFields,
  isBaseId,
  isBaseValue,
  type BaseTable,
  type BaseField,
  type BaseView,
  type BaseValue,
  type BaseSnapshot,
} from '@searsuite/sear-domain-base';
import { SearError } from '@searsuite/sear-foundation-error';

import { sameBaseData } from './sameBaseData';
import type { BaseTableOTOperation as Op } from './BaseTableOTOperation';

type Pair<T> = { prev: T; value: T };
export type BaseSchemaOperation =
  | ({ action: 'table'; p: ['tables', string] } & Pair<BaseTable | null>)
  | ({ action: 'tableName'; p: ['tables', string, 'name'] } & Pair<string>)
  | ({ action: 'primaryField'; p: ['tables', string, 'primaryFieldId'] } & Pair<string>)
  | ({
      action: 'field';
      p: ['tables', string, 'fields', string];
      cells: Record<string, BaseValue>;
    } & Pair<BaseField | null>)
  | ({ action: 'view'; p: ['tables', string, 'views', string] } & Pair<BaseView | null>)
  | ({
      action: 'schemaOrder';
      p: ['tableOrder'] | ['tables', string, 'fieldOrder' | 'viewOrder'];
      itemId: string;
    } & Pair<string[]>);

function requireItem(valid: boolean): void {
  if (!valid) throw new SearError('Invalid Base schema change.');
}

export function isSchemaOperation(op: Op): op is BaseSchemaOperation {
  return ['table', 'tableName', 'primaryField', 'field', 'view', 'schemaOrder'].includes(op.action);
}

export function validSchemaOperation(op: BaseSchemaOperation): boolean {
  const { p, prev, value } = op;
  if (op.action === 'schemaOrder') {
    const valid = (ids: string[]) => Array.isArray(ids) && ids.every(isBaseId) && new Set(ids).size === ids.length;
    return (
      ((p.length === 1 && p[0] === 'tableOrder') ||
        (p.length === 3 && p[0] === 'tables' && ['fieldOrder', 'viewOrder'].includes(p[2]))) &&
      isBaseId(op.itemId) &&
      valid(op.prev) &&
      valid(op.value) &&
      sameBaseData(
        op.prev.filter((id) => id !== op.itemId),
        op.value.filter((id) => id !== op.itemId),
      )
    );
  }
  if (p[0] !== 'tables') return false;
  if (op.action === 'tableName' || op.action === 'primaryField')
    return (
      p.length === 3 &&
      p[2] === (op.action === 'tableName' ? 'name' : 'primaryFieldId') &&
      typeof prev === 'string' &&
      typeof value === 'string' &&
      (op.action === 'tableName' || (isBaseId(prev) && isBaseId(value)))
    );
  const item = op.prev ?? op.value;
  if (
    !item ||
    ![prev, value].every(
      (v) =>
        v === null || (!!v && typeof v === 'object' && !Array.isArray(v) && 'name' in v && typeof v.name === 'string'),
    )
  )
    return false;
  if (op.action === 'table')
    return (
      p.length === 2 && (prev === null) !== (value === null) && 'fields' in item && 'records' in item && 'views' in item
    );
  if (p.length !== 4) return false;
  if (op.action === 'view') return p[2] === 'views' && 'visibleFieldIds' in item && 'sort' in item;
  return (
    p[2] === 'fields' &&
    'type' in item &&
    [op.prev, op.value].every((field) => {
      if (!field) return true;
      const rules = defaultBaseFields(field.type);
      return isBaseId(field.type) && (!rules?.validate || rules.validate(field));
    }) &&
    !!op.cells &&
    typeof op.cells === 'object' &&
    !Array.isArray(op.cells) &&
    Object.entries(op.cells).every(([id, v]) => isBaseId(id) && isBaseValue(v)) &&
    (!prev || !value || !Object.keys(op.cells).length)
  );
}

export function applySchema(snapshot: BaseSnapshot, op: BaseSchemaOperation): void {
  const table = snapshot.tables[op.p[1] ?? ''];
  if (op.action === 'schemaOrder') {
    if (op.p.length === 1) {
      requireItem(sameBaseData(snapshot.tableOrder, op.prev));
      snapshot.tableOrder = op.value;
    } else {
      const key = op.p[2];
      requireItem(!!table && sameBaseData(table[key], op.prev));
      table[key] = op.value;
    }
    return;
  }
  if (op.action === 'table') {
    requireItem(sameBaseData(table ?? null, op.prev));
    if (op.value) snapshot.tables[op.p[1]] = op.value;
    else delete snapshot.tables[op.p[1]];
    return;
  }
  requireItem(!!table);
  if (op.action === 'tableName' || op.action === 'primaryField') {
    requireItem(table[op.p[2]] === op.prev);
    table[op.p[2]] = op.value;
    return;
  }
  const id = op.p[3];
  if (op.action === 'view') {
    requireItem(sameBaseData(table.views[id] ?? null, op.prev));
    if (op.value) table.views[id] = op.value;
    else delete table.views[id];
    return;
  }
  requireItem(sameBaseData(table.fields[id] ?? null, op.prev));
  requireItem(Object.keys(op.cells).every((key) => Object.hasOwn(table.records, key)));
  if (!op.value) {
    for (const [key, row] of Object.entries(table.records)) {
      requireItem(sameBaseData(row.values[id], op.cells[key]));
      delete row.values[id];
    }
    delete table.fields[id];
  } else {
    table.fields[id] = op.value;
    for (const [key, value] of Object.entries(op.cells)) {
      table.records[key].values[id] = value;
    }
  }
}

/** Preserve unrelated view settings while removing references to a deleted field. */
export function withoutField(view: BaseView, id: string): BaseView {
  const value = OTClone(view);
  value.visibleFieldIds = value.visibleFieldIds.filter((field) => field !== id);
  value.sort = value.sort.filter((rule) => rule.fieldId !== id);
  if (value.groupFieldId === id) delete value.groupFieldId;
  return value;
}
