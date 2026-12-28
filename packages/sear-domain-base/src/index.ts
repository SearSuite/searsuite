/**
 * Versioned Base document schema, identity helpers and referential integrity checks.
 * @packageDocumentation
 */
import { SearError } from '@searsuite/sear-foundation-error';

export type BaseValue = string | number | boolean | string[];
export interface BaseRecord {
  values: Record<string, BaseValue>;
}

export type BaseField = { name: string } & (
  | { type: 'text' | 'number' | 'checkbox' | 'date' | 'dateTime' }
  | { type: 'singleSelect' | 'multiSelect'; options: Record<string, { name: string }>; optionOrder: string[] }
  /** One read-only expression per field. Field[id] binds a stable ID in the current record. */
  | { type: 'formula'; formula: string }
  | { type: 'relation'; targetTableId: string }
);

export interface BaseView {
  name: string;
  type: 'grid' | 'calendar' | 'kanban';
  visibleFieldIds: string[];
  sort: { fieldId: string; direction: 'asc' | 'desc' }[];
  groupFieldId?: string;
}

export interface BaseTable {
  name: string;
  primaryFieldId: string;
  fields: Record<string, BaseField>;
  fieldOrder: string[];
  records: Record<string, BaseRecord>;
  recordOrder: string[];
  views: Record<string, BaseView>;
  viewOrder: string[];
}

export interface BaseLink {
  targetTableId: string;
  tableId: string;
  fieldId: string;
  recordId: string;
  targetRecordId: string;
}

export interface BaseSnapshot {
  schemaVersion: 1;
  tables: Record<string, BaseTable>;
  tableOrder: string[];
  links: Record<string, BaseLink>;
}

export function createBaseSnapshot(): BaseSnapshot {
  return { schemaVersion: 1, tables: {}, tableOrder: [], links: {} };
}

export function baseLinkId(link: BaseLink): string {
  return JSON.stringify([link.tableId, link.fieldId, link.recordId, link.targetRecordId]);
}

export function isBaseId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && !Object.hasOwn(Object.prototype, id);
}

function requireValid(valid: boolean): void {
  if (!valid) throw new SearError('Invalid Base snapshot or reference.');
}

function checkOrder(order: string[], items: Record<string, unknown>): void {
  requireValid(
    Array.isArray(order) &&
      new Set(order).size === order.length &&
      order.length === Object.keys(items).length &&
      order.every((id) => isBaseId(id) && Object.hasOwn(items, id)),
  );
}

/** Validate the storage envelope independently of the host-selected formula parser. */
export function isBaseFormula(source: unknown): source is string {
  return typeof source === 'string' && source.startsWith('=') && source.slice(1).trim().length > 0;
}

export function isBaseValue(value: unknown): value is BaseValue {
  return (
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    Number.isFinite(value) ||
    (Array.isArray(value) && value.length > 0 && value.every(isBaseId) && new Set(value).size === value.length)
  );
}

function accepts(field: BaseField, value: BaseValue): boolean {
  switch (field.type) {
    case 'text':
      return typeof value === 'string';
    case 'checkbox':
      return typeof value === 'boolean';
    case 'number':
      return Number.isFinite(value);
    case 'dateTime':
      return Number.isSafeInteger(value);
    case 'date':
      return (
        typeof value === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        Number.isFinite(Date.parse(value)) &&
        new Date(value).toISOString().slice(0, 10) === value
      );
    case 'singleSelect':
      return typeof value === 'string' && Object.hasOwn(field.options, value);
    case 'multiSelect':
      return (
        Array.isArray(value) &&
        value.every((id, index) => Object.hasOwn(field.options, id) && (index === 0 || value[index - 1] < id))
      );
    case 'formula':
    case 'relation':
      return false;
  }
}

export function validateBaseSnapshot(snapshot: BaseSnapshot): void {
  requireValid(snapshot.schemaVersion === 1);
  checkOrder(snapshot.tableOrder, snapshot.tables);
  for (const table of Object.values(snapshot.tables)) {
    requireValid(typeof table.name === 'string');
    checkOrder(table.fieldOrder, table.fields);
    checkOrder(table.recordOrder, table.records);
    checkOrder(table.viewOrder, table.views);
    requireValid(table.fieldOrder.includes(table.primaryFieldId));
    for (const field of Object.values(table.fields)) {
      requireValid(
        typeof field.name === 'string' &&
          [
            'text',
            'number',
            'checkbox',
            'date',
            'dateTime',
            'singleSelect',
            'multiSelect',
            'formula',
            'relation',
          ].includes(field.type),
      );
      if (field.type === 'formula') requireValid(isBaseFormula(field.formula));
      if (field.type === 'relation') requireValid(snapshot.tableOrder.includes(field.targetTableId));
      if (field.type === 'singleSelect' || field.type === 'multiSelect') {
        checkOrder(field.optionOrder, field.options);
        requireValid(Object.values(field.options).every((option) => typeof option?.name === 'string'));
      }
    }
    for (const view of Object.values(table.views)) {
      requireValid(
        typeof view.name === 'string' &&
          ['grid', 'calendar', 'kanban'].includes(view.type) &&
          Array.isArray(view.visibleFieldIds) &&
          Array.isArray(view.sort) &&
          new Set(view.visibleFieldIds).size === view.visibleFieldIds.length &&
          new Set(view.sort.map((rule) => rule.fieldId)).size === view.sort.length &&
          view.visibleFieldIds.every((id) => table.fieldOrder.includes(id)) &&
          view.sort.every(
            (rule) => table.fieldOrder.includes(rule.fieldId) && ['asc', 'desc'].includes(rule.direction),
          ) &&
          (view.groupFieldId === undefined || table.fieldOrder.includes(view.groupFieldId)),
      );
    }
    for (const record of Object.values(table.records)) {
      for (const [id, value] of Object.entries(record.values)) {
        requireValid(
          isBaseId(id) && Object.hasOwn(table.fields, id) && isBaseValue(value) && accepts(table.fields[id], value),
        );
      }
    }
  }
  for (const [id, link] of Object.entries(snapshot.links)) {
    requireValid(id === baseLinkId(link) && snapshot.tableOrder.includes(link.tableId));
    const table = snapshot.tables[link.tableId];
    const field = table.fields[link.fieldId];
    requireValid(
      table.recordOrder.includes(link.recordId) &&
        field?.type === 'relation' &&
        field.targetTableId === link.targetTableId &&
        snapshot.tables[field.targetTableId].recordOrder.includes(link.targetRecordId),
    );
  }
}
