/**
 * Versioned Base document schema, identity helpers and referential integrity checks.
 * @packageDocumentation
 */

/** Persisted scalar or list of selected identifiers. Blank cells omit the entry. */
export type BaseValue = string | number | boolean | string[];
/** Sparse field values for one record. */
export interface BaseRecord {
  /** Maps field identifiers to stored values. Links live in the snapshot link index. */
  values: Record<string, BaseValue>;
}

interface SelectOptions {
  options: Record<string, { name: string }>;
  optionOrder: string[];
}

/** Plugins can augment this map with their persisted field configuration. Runtime support is editor-local. */
export interface BaseFieldTypes {
  /** Stores a string without further configuration. */
  text: unknown;
  /** Stores a finite numeric value. */
  number: unknown;
  /** Stores a boolean checked state. */
  checkbox: unknown;
  /** Stores a validated calendar date in YYYY-MM-DD form. */
  date: unknown;
  /** Stores a timestamp as a safe integer. */
  dateTime: unknown;
  /** Stores one identifier from the configured options. */
  singleSelect: SelectOptions;
  /** Stores distinct option identifiers in sorted order. */
  multiSelect: SelectOptions;
  /** Stores an expression evaluated separately for each record. */
  formula: { formula: string };
  /** Identifies the target table for links from this field. */
  relation: { targetTableId: string };
}

/** Combines a display name and type with the configuration registered for that type. */
export type BaseField<K extends keyof BaseFieldTypes = keyof BaseFieldTypes> = {
  [T in K]: { name: string; type: T } & BaseFieldTypes[T];
}[K];

/** Presentation settings referencing stable field identifiers. */
export interface BaseView {
  /** Label displayed below the owning table. */
  name: string;
  /** Presentation kind of the view. */
  type: 'grid' | 'calendar' | 'kanban';
  /** Fields in their display order for this view. */
  visibleFieldIds: string[];
  /** Sort keys in priority order with a direction per field. */
  sort: { fieldId: string; direction: 'asc' | 'desc' }[];
  /** Optional field used to group records. */
  groupFieldId?: string;
}

/** A record collection with shared schema and saved views. */
export interface BaseTable {
  /** Label displayed in book navigation. */
  name: string;
  /** Field used as the primary label for records. */
  primaryFieldId: string;
  /** Field definitions keyed by stable identifier. */
  fields: Record<string, BaseField>;
  /** Default ordering of fields in the table. */
  fieldOrder: string[];
  /** Record contents keyed independently of row positions. */
  records: Record<string, BaseRecord>;
  /** Base ordering before applying a view sort. */
  recordOrder: string[];
  /** Saved views keyed by table-local identifier. */
  views: Record<string, BaseView>;
  /** Sequence used when listing the views of this table. */
  viewOrder: string[];
}

/** Directed relationship from a relation cell to a target record. */
export interface BaseLink {
  /** Table referenced by the relation field. */
  targetTableId: string;
  /** Table containing the source cell. */
  tableId: string;
  /** Relation field on the source record. */
  fieldId: string;
  /** Source record within the owning table. */
  recordId: string;
  /** Linked record within the target table. */
  targetRecordId: string;
}

/** Versioned book data for persistence and collaboration. */
export interface BaseSnapshot {
  /** Version of the storage layout. */
  schemaVersion: 1;
  /** Tables keyed by stable identifier. */
  tables: Record<string, BaseTable>;
  /** Order in which tables appear in navigation. */
  tableOrder: string[];
  /** Directed relationships indexed by baseLinkId. */
  links: Record<string, BaseLink>;
}

/** Creates an empty book document with independent maps and order arrays. */
export function createBaseSnapshot(): BaseSnapshot {
  return { schemaVersion: 1, tables: {}, tableOrder: [], links: {} };
}

/** Encodes the source cell and target record into a stable link key. */
export function baseLinkId(link: BaseLink): string {
  return JSON.stringify([link.tableId, link.fieldId, link.recordId, link.targetRecordId]);
}

export { isBaseId, isBaseFormula } from './baseValidation';
import { isBaseId, requireValid, checkOrder } from './baseValidation';

/** Checks storage shape before applying field-specific validation. */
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
