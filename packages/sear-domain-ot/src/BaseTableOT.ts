import { withoutField, applySchema, isSchemaOperation } from './BaseSchemaOperation';
import { sameBaseData } from './sameBaseData';
import {
  type BaseFieldLookup,
  defaultBaseFields,
  baseLinkId,
  validateBaseSnapshot,
  type BaseSnapshot,
  type BaseRecord,
} from '@searsuite/sear-domain-base';
import { SearError } from '@searsuite/sear-foundation-error';
import { BaseOT, OTClone, OTTransformPriority, type OTOperation } from './BaseOT';
import {
  createBaseLinkOTOperation,
  isBaseTableOTOperation,
  touchesRecord,
  type BaseTableOTOperation as Op,
} from './BaseTableOTOperation';

function check(actual: unknown, expected: unknown): void {
  if (!sameBaseData(actual, expected)) throw new SearError('Conflicting Base operation precondition.');
}

type Edit = Extract<Op, { action: 'setValue' | 'setOption' }>;
function edit(record: BaseRecord, op: Edit): void {
  const field = op.p[5];
  const current = record.values[field] ?? null;
  if (op.action === 'setValue') {
    check(current, op.prev);
    if (op.value === null) delete record.values[field];
    else record.values[field] = op.value;
    return;
  }
  if (current !== null && !Array.isArray(current)) throw new SearError('Expected a multi-select field.');
  const options = new Set(current ?? []);
  check(options.has(op.p[6]), op.prev);
  if (op.value) options.add(op.p[6]);
  else options.delete(op.p[6]);
  if (options.size) record.values[field] = Array.from(options).sort();
  else delete record.values[field];
}

function applyOne(snapshot: BaseSnapshot, op: Op, fields?: BaseFieldLookup): void {
  if (isSchemaOperation(op)) return applySchema(snapshot, op);
  if (op.action === 'setLink') {
    check(Object.hasOwn(snapshot.links, op.p[1]), op.prev);
    if (op.value) snapshot.links[op.p[1]] = op.link;
    else delete snapshot.links[op.p[1]];
    return;
  }
  const table = snapshot.tables[op.p[1]];
  if (!table) throw new SearError('Unknown Base table.');
  if (op.action === 'order') {
    check(table.recordOrder, op.prev);
    table.recordOrder = op.value;
    return;
  }
  const id = op.p[3];
  const record = table.records[id];
  if (op.action === 'record') {
    check(record ?? null, op.prev);
    if (op.value) table.records[id] = op.value;
    else delete table.records[id];
    for (const link of op.links) {
      const key = baseLinkId(link);
      check(Object.hasOwn(snapshot.links, key), op.value === null);
      if (op.value) snapshot.links[key] = link;
      else delete snapshot.links[key];
    }
    return;
  }
  if (!record) throw new SearError('Unknown Base record.');
  const field = table.fields[op.p[5]];
  // Transforming a deleted table replays structurally valid operations without an editor.
  if (fields) {
    const rules = field && fields(field.type);
    if (!rules?.accepts || !!rules.multiOption !== (op.action === 'setOption'))
      throw new SearError('Invalid Base field operation.');
    if (op.action === 'setOption' && !rules.hasOption?.(field, op.p[6])) throw new SearError('Unknown Base option.');
  }
  edit(record, op);
}

type Order = { recordId: string; prev: string[]; value: string[] };
function mergeOrder(winner: Order, other: Order): string[] {
  const id = winner.recordId;
  const index = winner.value.indexOf(id);
  // Concurrent inserts into the same gap place the priority record first.
  if (
    !winner.prev.includes(id) &&
    !other.prev.includes(other.recordId) &&
    index === other.value.indexOf(other.recordId) &&
    id !== other.recordId
  ) {
    const ordered = [...other.value];
    ordered.splice(index, 0, id);
    return ordered;
  }
  const result = other.value.filter((item) => item !== id);
  if (index < 0) return result;
  const remaining = new Set(result);
  const anchor = winner.value.slice(index + 1).find((item) => remaining.has(item));
  result.splice(anchor === undefined ? result.length : result.indexOf(anchor), 0, id);
  return result;
}

function resolveOrder(own: Order, other: Order, left: boolean): string[] {
  const same = own.recordId === other.recordId;
  const wins =
    same && own.value.includes(own.recordId) !== other.value.includes(other.recordId)
      ? !own.value.includes(own.recordId)
      : left;
  if (same && !wins) return other.value;
  return wins ? mergeOrder(own, other) : mergeOrder(other, own);
}

type Row = Extract<Op, { action: 'record' }>;
function affects(row: Row, other: Op): boolean {
  if (other.action === 'setLink') return touchesRecord(other.link, row.p[1], row.p[3]);
  return (
    (other.action === 'setOption' || other.action === 'setValue') && other.p[1] === row.p[1] && other.p[3] === row.p[3]
  );
}

// A column deletion must undo to the values present after concurrent cell edits.
function rebaseColumn(own: Op, other: Op): Op[] | undefined {
  if (own.action === 'field' && own.prev && !own.value && other.p[1] === own.p[1]) {
    const id = own.p[3];
    if ((other.action === 'setValue' || other.action === 'setOption') && other.p[5] === id) {
      const record: BaseRecord = { values: {} };
      if (Object.hasOwn(own.cells, other.p[3])) record.values[id] = own.cells[other.p[3]];
      edit(record, other);
      if (Object.hasOwn(record.values, id)) own.cells[other.p[3]] = record.values[id];
      else delete own.cells[other.p[3]];
    }
    if (other.action === 'record') {
      if (other.value && Object.hasOwn(other.value.values, id)) own.cells[other.p[3]] = other.value.values[id];
      else delete own.cells[other.p[3]];
    }
  }
  if (other.action === 'field' && other.prev && !other.value && other.p[1] === own.p[1]) {
    if ((own.action === 'setValue' || own.action === 'setOption') && own.p[5] === other.p[3]) return [];
    if (own.action === 'record') {
      const row = own.prev ?? own.value;
      if (row) delete row.values[other.p[3]];
    }
  }
  return undefined;
}

// A rename must not overwrite an independent visibility, sort or grouping change.
function mergeView(own: Extract<Op, { action: 'view' }>, other: Extract<Op, { action: 'view' }>, left: boolean): Op[] {
  if (!own.prev || !own.value || !other.value) throw new SearError('Duplicate Base view ID.');
  const base = own.prev;
  const value = { ...other.value };
  const choose = <T>(before: T, local: T, remote: T) =>
    sameBaseData(before, local) || (!left && !sameBaseData(before, remote)) ? remote : local;
  value.name = choose(base.name, own.value.name, other.value.name);
  value.type = choose(base.type, own.value.type, other.value.type);
  value.visibleFieldIds = choose(base.visibleFieldIds, own.value.visibleFieldIds, other.value.visibleFieldIds);
  value.sort = choose(base.sort, own.value.sort, other.value.sort);
  const group = choose(base.groupFieldId, own.value.groupFieldId, other.value.groupFieldId);
  if (group === undefined) delete value.groupFieldId;
  else value.groupFieldId = group;
  return sameBaseData(value, other.value) ? [] : [{ ...own, prev: other.value, value }];
}

function rebase(own: Op, other: Op, left: boolean): Op[] {
  if (
    own.action === 'table' &&
    own.prev &&
    other.action !== 'table' &&
    other.p[0] === 'tables' &&
    other.p[1] === own.p[1]
  ) {
    const draft: BaseSnapshot = {
      schemaVersion: 1,
      tables: { [own.p[1]]: own.prev },
      tableOrder: [own.p[1]],
      links: {},
    };
    applyOne(draft, other.action === 'record' ? { ...other, links: [] } : other);
    return [own];
  }
  if (
    other.action === 'table' &&
    other.prev &&
    own.p[0] === 'tables' &&
    own.p[1] === other.p[1] &&
    own.action !== 'table'
  )
    return [];
  if (own.action === 'field' || other.action === 'field') {
    const adjusted = rebaseColumn(own, other);
    if (adjusted) return adjusted;
  }
  if (own.action === 'record' && other.action === 'record' && own.prev && other.prev && !sameBaseData(own.p, other.p)) {
    own.links = own.links.filter((link) => !touchesRecord(link, other.p[1], other.p[3]));
  }
  if (own.action === 'record' && affects(own, other)) {
    if (!own.prev) throw new SearError('Concurrent write to a new Base record.');
    if (other.action === 'setLink') {
      if (other.value) own.links.push(other.link);
      else own.links = own.links.filter((link) => baseLinkId(link) !== other.p[1]);
    } else if (other.action === 'setOption' || other.action === 'setValue') edit(own.prev, other);
    return [own];
  }
  if (other.action === 'record' && affects(other, own)) return [];
  if (!sameBaseData(own.p, other.p)) return [own];
  check(own.prev, other.prev);
  if (own.action === 'schemaOrder' && other.action === 'schemaOrder') {
    const first = { ...own, recordId: own.itemId };
    const second = { ...other, recordId: other.itemId };
    const value = resolveOrder(first, second, left);
    return sameBaseData(value, other.value) ? [] : [{ ...own, prev: other.value, value }];
  }
  if (isSchemaOperation(own) && isSchemaOperation(other)) {
    if (sameBaseData(own.value, other.value) || other.value === null) return [];
    if (own.action === 'view' && other.action === 'view' && own.value) return mergeView(own, other, left);
    if (own.action === 'table' || other.action === 'table') throw new SearError('Duplicate Base table ID.');
    if (own.value !== null && !left) return [];
    return [{ ...own, prev: other.value } as Op];
  }
  if (own.action === 'order' && other.action === 'order') {
    const value = resolveOrder(own, other, left);
    return sameBaseData(value, other.value) ? [] : [{ ...own, prev: other.value, value }];
  }
  if (own.action === 'record' && other.action === 'record') {
    check(own.value, other.value);
    return [];
  }
  if (sameBaseData(own.value, other.value) || !left) return [];
  if (own.action !== 'setValue' || other.action !== 'setValue') throw new SearError('Incompatible Base operations.');
  return [{ ...own, prev: other.value }];
}

// Links live outside the table tree. A concurrent addition needs an explicit
// inverse on the deleting side so undo can restore the remote link as well.
function dropsLink(
  operations: Op[],
  link: Extract<Op, { action: 'setLink' }>['link'],
  fields: BaseFieldLookup,
): boolean {
  return operations.some((op) => {
    if (op.action === 'table' && !op.value) return op.p[1] === link.tableId || op.p[1] === link.targetTableId;
    return (
      op.action === 'field' &&
      op.p[1] === link.tableId &&
      op.p[3] === link.fieldId &&
      (!op.value || fields(op.value.type)?.target?.(op.value) !== link.targetTableId)
    );
  });
}

// A view created or reconfigured on another client can introduce references
// that were absent when the deletion batch was built.
function cleanConcurrentViews(result: Op[], remote: Op[]): Op[] {
  const dropped = (ops: Op[]) =>
    ops.filter((op): op is Extract<Op, { action: 'field' }> => op.action === 'field' && !op.value);
  const localDrops = dropped(result);
  const remoteDrops = dropped(remote);
  if (!localDrops.length && !remoteDrops.length) return result;
  const views = new Map<string, Extract<Op, { action: 'view' }>>();
  for (const op of remote) if (op.action === 'view') views.set(JSON.stringify(op.p), op);
  for (const op of result) {
    if (op.action !== 'view') continue;
    views.delete(JSON.stringify(op.p));
    for (const field of remoteDrops) {
      if (field.p[1] !== op.p[1]) continue;
      if (op.prev) op.prev = withoutField(op.prev, field.p[3]);
      if (op.value) op.value = withoutField(op.value, field.p[3]);
    }
    for (const field of localDrops)
      if (op.value && field.p[1] === op.p[1]) op.value = withoutField(op.value, field.p[3]);
  }
  for (const op of views.values()) {
    if (!op.value || result.some((item) => item.action === 'table' && item.p[1] === op.p[1] && !item.value)) continue;
    let value = op.value;
    for (const field of localDrops) if (field.p[1] === op.p[1]) value = withoutField(value, field.p[3]);
    if (!sameBaseData(value, op.value)) result.push({ ...op, prev: op.value, value });
  }
  return result;
}

export class BaseTableOT extends BaseOT {
  constructor() {
    super('BaseTableOT');
  }

  public static checkValidOp(operations: OTOperation[]): void {
    if (!operations.every(isBaseTableOTOperation)) throw new SearError('Invalid Base operation.');
    super.checkValidOp(operations);
  }

  /** Publish only after the entire batch passes referential integrity checks. */
  public static apply(
    snapshot: BaseSnapshot,
    operations: Op[],
    fields: BaseFieldLookup = defaultBaseFields,
  ): BaseSnapshot {
    BaseTableOT.checkValidOp(operations);
    const draft = OTClone(snapshot);
    for (const op of OTClone(operations)) applyOne(draft, op, fields);
    validateBaseSnapshot(draft, fields);
    return draft;
  }

  public static append(destination: Op[], current: Op): void {
    BaseTableOT.checkValidOp([current]);
    destination.push(OTClone(current));
  }

  public static compose(first: Op[], second: Op[]): Op[] {
    BaseTableOT.checkValidOp(first);
    const result = OTClone(first);
    for (const op of second) BaseTableOT.append(result, op);
    return result;
  }

  public static invert(operations: Op[]): Op[] {
    BaseTableOT.checkValidOp(operations);
    return OTClone(operations)
      .reverse()
      .map((op) => ({ ...op, prev: op.value, value: op.prev } as Op));
  }

  public static transform(
    operations: Op[],
    other: Op[],
    priority: OTTransformPriority,
    fields: BaseFieldLookup = defaultBaseFields,
  ): Op[] {
    BaseTableOT.checkValidOp(operations);
    BaseTableOT.checkValidOp(other);
    const left = priority === OTTransformPriority.LEFT;
    const cleanup: Op[] = [];
    let concurrent = OTClone(other);
    for (const op of concurrent) {
      if (op.action === 'setLink' && dropsLink(operations, op.link, fields)) {
        if (op.value) cleanup.push(createBaseLinkOTOperation(op.link, false));
        else {
          const index = cleanup.findIndex((item) => item.p[1] === op.p[1]);
          if (index >= 0) cleanup.splice(index, 1);
        }
      }
    }
    const result: Op[] = [];
    for (const operation of OTClone(operations)) {
      if (operation.action === 'setLink' && operation.value && dropsLink(other, operation.link, fields)) continue;
      let current: Op[] = [operation];
      const next: Op[] = [];
      for (const remote of concurrent) {
        const local = current[0];
        if (!local) {
          next.push(remote);
          continue;
        }
        next.push(...rebase(OTClone(remote), OTClone(local), !left));
        current = rebase(local, remote, left);
      }
      result.push(...current);
      concurrent = next;
    }
    return cleanConcurrentViews([...cleanup, ...result], OTClone(other));
  }
}
