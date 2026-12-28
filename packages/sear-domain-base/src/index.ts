/**
 * Versioned Base document schema, identity helpers and referential integrity checks.
 * @packageDocumentation
 */

export type BaseValue = string | number | boolean | string[];
export interface BaseRecord {
  values: Record<string, BaseValue>;
}

interface SelectOptions {
  options: Record<string, { name: string }>;
  optionOrder: string[];
}

/** Plugins can augment this map with their persisted field configuration. Runtime support is editor-local. */
export interface BaseFieldTypes {
  text: unknown;
  number: unknown;
  checkbox: unknown;
  date: unknown;
  dateTime: unknown;
  singleSelect: SelectOptions;
  multiSelect: SelectOptions;
  formula: { formula: string };
  relation: { targetTableId: string };
}

export type BaseField<K extends keyof BaseFieldTypes = keyof BaseFieldTypes> = {
  [T in K]: { name: string; type: T } & BaseFieldTypes[T];
}[K];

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

export { isBaseId, isBaseFormula } from './baseValidation';
import { isBaseId, requireValid, checkOrder } from './baseValidation';

export function isBaseValue(value: unknown): value is BaseValue {
  return (
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    Number.isFinite(value) ||
    (Array.isArray(value) && value.length > 0 && value.every(isBaseId) && new Set(value).size === value.length)
  );
}

export { defaultBaseFields, builtinBaseFields, type BaseFieldRules, type BaseFieldLookup } from './BaseFieldRules';
import { defaultBaseFields, type BaseFieldLookup } from './BaseFieldRules';

/** OT and standalone validation accept the same schema reader as a mounted editor. */
export function validateBaseSnapshot(snapshot: BaseSnapshot, fields: BaseFieldLookup = defaultBaseFields): void {
  requireValid(snapshot.schemaVersion === 1);
  checkOrder(snapshot.tableOrder, snapshot.tables);
  for (const table of Object.values(snapshot.tables)) {
    requireValid(typeof table.name === 'string');
    checkOrder(table.fieldOrder, table.fields);
    checkOrder(table.recordOrder, table.records);
    checkOrder(table.viewOrder, table.views);
    requireValid(table.fieldOrder.includes(table.primaryFieldId));
    for (const field of Object.values(table.fields)) {
      const rules = isBaseId(field.type) ? fields(field.type) : undefined;
      requireValid(typeof field.name === 'string' && !!rules && (!rules.validate || rules.validate(field)));
      const target = rules?.target?.(field);
      if (target !== undefined) requireValid(snapshot.tableOrder.includes(target));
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
          isBaseId(id) &&
            Object.hasOwn(table.fields, id) &&
            isBaseValue(value) &&
            fields(table.fields[id].type)?.accepts?.(table.fields[id], value) === true,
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
        !!field &&
        fields(field.type)?.target?.(field) === link.targetTableId &&
        snapshot.tables[link.targetTableId].recordOrder.includes(link.targetRecordId),
    );
  }
}
