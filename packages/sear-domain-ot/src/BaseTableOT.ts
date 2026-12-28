import { baseLinkId, validateBaseSnapshot, type BaseSnapshot, type BaseRecord } from '@searsuite/sear-domain-base';
import { SearError } from '@searsuite/sear-foundation-error';
import { BaseOT, OTClone, OTTransformPriority, type OTOperation } from './BaseOT';
import {
  isBaseTableOTOperation,
  sameBaseData,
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

function applyOne(snapshot: BaseSnapshot, op: Op): void {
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
  if (!field || (field.type === 'multiSelect') !== (op.action === 'setOption'))
    throw new SearError('Invalid Base field operation.');
  if (op.action === 'setOption' && field.type === 'multiSelect' && !Object.hasOwn(field.options, op.p[6]))
    throw new SearError('Unknown Base option.');
  edit(record, op);
}

type Order = Extract<Op, { action: 'order' }>;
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

type Row = Extract<Op, { action: 'record' }>;
function affects(row: Row, other: Op): boolean {
  if (other.action === 'setLink') return touchesRecord(other.link, row.p[1], row.p[3]);
  return (
    (other.action === 'setOption' || other.action === 'setValue') && other.p[1] === row.p[1] && other.p[3] === row.p[3]
  );
}

function rebase(own: Op, other: Op, left: boolean): Op[] {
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
  if (own.action === 'order' && other.action === 'order') {
    const same = own.recordId === other.recordId;
    const ownWins =
      same && own.value.includes(own.recordId) !== other.value.includes(other.recordId)
        ? !own.value.includes(own.recordId)
        : left;
    if (same && !ownWins) return [];
    const value = ownWins ? mergeOrder(own, other) : mergeOrder(other, own);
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

export class BaseTableOT extends BaseOT {
  constructor() {
    super('BaseTableOT');
  }

  public static checkValidOp(operations: OTOperation[]): void {
    if (!operations.every(isBaseTableOTOperation)) throw new SearError('Invalid Base operation.');
    super.checkValidOp(operations);
  }

  /** Publish only after the entire batch passes referential integrity checks. */
  public static apply(snapshot: BaseSnapshot, operations: Op[]): BaseSnapshot {
    BaseTableOT.checkValidOp(operations);
    const draft = OTClone(snapshot);
    for (const op of OTClone(operations)) applyOne(draft, op);
    validateBaseSnapshot(draft);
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

  public static transform(operations: Op[], other: Op[], priority: OTTransformPriority): Op[] {
    BaseTableOT.checkValidOp(operations);
    BaseTableOT.checkValidOp(other);
    const left = priority === OTTransformPriority.LEFT;
    let concurrent = OTClone(other);
    const result: Op[] = [];
    for (const operation of OTClone(operations)) {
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
    return result;
  }
}
