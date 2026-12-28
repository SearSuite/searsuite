import {
  baseLinkId,
  isBaseId,
  isBaseValue,
  type BaseRecord,
  type BaseValue,
  type BaseLink,
  type BaseSnapshot,
} from '@searsuite/sear-domain-base';
import { SearError } from '@searsuite/sear-foundation-error';
import { OTClone } from './BaseOT';

type CellPath = ['tables', string, 'records', string, 'values', string];
export type BaseTableOTOperation =
  | { action: 'setValue'; p: CellPath; prev: BaseValue | null; value: BaseValue | null }
  | { action: 'setOption'; p: [...CellPath, string]; prev: boolean; value: boolean }
  | { action: 'setLink'; p: ['links', string]; link: BaseLink; prev: boolean; value: boolean }
  | {
      action: 'record';
      p: ['tables', string, 'records', string];
      prev: BaseRecord | null;
      value: BaseRecord | null;
      links: BaseLink[];
    }
  | { action: 'order'; p: ['tables', string, 'recordOrder']; recordId: string; prev: string[]; value: string[] };

export function createBaseValueOTOperation(
  table: string,
  record: string,
  field: string,
  prev: BaseValue | null,
  value: BaseValue | null,
): BaseTableOTOperation {
  return OTClone({ action: 'setValue', p: ['tables', table, 'records', record, 'values', field], prev, value });
}

export function createBaseOptionOTOperation(
  table: string,
  record: string,
  field: string,
  option: string,
  value: boolean,
): BaseTableOTOperation {
  return { action: 'setOption', p: ['tables', table, 'records', record, 'values', field, option], prev: !value, value };
}

export function createBaseLinkOTOperation(link: BaseLink, value: boolean): BaseTableOTOperation {
  return { action: 'setLink', p: ['links', baseLinkId(link)], link: OTClone(link), prev: !value, value };
}

export function touchesRecord(link: BaseLink, table: string, record: string): boolean {
  return (
    (link.tableId === table && link.recordId === record) ||
    (link.targetTableId === table && link.targetRecordId === record)
  );
}

/** Insert before an anchor, move an existing record, or remove it with its incident links. */
export function createBaseRecordOTOperations(
  snapshot: BaseSnapshot,
  tableId: string,
  recordId: string,
  change:
    | { action: 'insert'; record: BaseRecord; before?: string }
    | { action: 'move'; before?: string }
    | { action: 'delete' },
): BaseTableOTOperation[] {
  const table = snapshot.tables[tableId];
  if (
    !isBaseId(tableId) ||
    !table ||
    !isBaseId(recordId) ||
    Object.hasOwn(table.records, recordId) === (change.action === 'insert')
  ) {
    throw new SearError('Invalid Base record identity.');
  }
  const prev = table.recordOrder;
  const value = prev.filter((id) => id !== recordId);
  if (change.action !== 'delete') {
    const index = change.before === undefined ? value.length : value.indexOf(change.before);
    if (index < 0) throw new SearError('Unknown Base order anchor.');
    value.splice(index, 0, recordId);
  }
  const order: BaseTableOTOperation = {
    action: 'order',
    p: ['tables', tableId, 'recordOrder'],
    recordId,
    prev: [...prev],
    value,
  };
  if (change.action === 'move') return [order];
  const deleting = change.action === 'delete';
  const record: BaseTableOTOperation = {
    action: 'record',
    p: ['tables', tableId, 'records', recordId],
    prev: deleting ? OTClone(table.records[recordId]) : null,
    value: deleting ? null : OTClone(change.record),
    links: deleting
      ? OTClone(Object.values(snapshot.links).filter((link) => touchesRecord(link, tableId, recordId)))
      : [],
  };
  return [record, order];
}

function validLink(link: BaseLink): boolean {
  return !!link && [link.tableId, link.fieldId, link.recordId, link.targetTableId, link.targetRecordId].every(isBaseId);
}

export function isBaseTableOTOperation(input: unknown): input is BaseTableOTOperation {
  if (!input || typeof input !== 'object') return false;
  const op = input as BaseTableOTOperation;
  const { p, prev, value } = op;
  if (!Array.isArray(p) || !p.every(isBaseId)) return false;
  const toggle = typeof prev === 'boolean' && value === !prev;
  if (op.action === 'setLink')
    return toggle && p.length === 2 && p[0] === 'links' && validLink(op.link) && p[1] === baseLinkId(op.link);
  if (p[0] !== 'tables') return false;
  if (op.action === 'order') {
    const valid = (ids: string[]) => Array.isArray(ids) && ids.every(isBaseId) && new Set(ids).size === ids.length;
    return (
      p.length === 3 &&
      p[2] === 'recordOrder' &&
      isBaseId(op.recordId) &&
      valid(op.prev) &&
      valid(op.value) &&
      sameBaseData(
        op.prev.filter((id) => id !== op.recordId),
        op.value.filter((id) => id !== op.recordId),
      )
    );
  }
  if (p[2] !== 'records') return false;
  if (op.action === 'record') {
    const record = op.prev ?? op.value;
    return (
      p.length === 4 &&
      (prev === null) !== (value === null) &&
      !!record?.values &&
      typeof record.values === 'object' &&
      !Array.isArray(record.values) &&
      Object.entries(record.values).every(([id, v]) => isBaseId(id) && isBaseValue(v)) &&
      Array.isArray(op.links) &&
      op.links.every((link) => validLink(link) && touchesRecord(link, p[1], p[3])) &&
      new Set(op.links.map(baseLinkId)).size === op.links.length
    );
  }
  if (p[4] !== 'values') return false;
  if (op.action === 'setOption') return p.length === 7 && toggle;
  return op.action === 'setValue' && p.length === 6 && [prev, value].every((v) => v === null || isBaseValue(v));
}

export function sameBaseData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const right = b as Record<string, unknown>;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([key, v]) => Object.hasOwn(b, key) && sameBaseData(v, right[key]))
  );
}
