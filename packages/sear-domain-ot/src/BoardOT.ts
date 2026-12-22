import {
  BoardNodeCollection,
  sameBoardResource,
  type BoardNode,
  type BoardNodeGeometry,
} from '@searsuite/sear-domain-board';
import { SearError } from '@searsuite/sear-foundation-error';
import { BaseOT, OTTransformPriority, type OTOperation } from './BaseOT';
import {
  BoardOTActionName,
  BoardOTChangeType,
  createBoardNodeOTOperation,
  isBoardOTOperation,
  type BoardOTOperation,
} from './BoardOTOperation';

/** Operational transformation for stable-ID Board placements. */
export class BoardOT extends BaseOT {
  constructor() {
    super('BoardOT');
  }

  /** Validates every reversible placement operation. */
  public static checkValidOp(operations: OTOperation[]): void {
    if (!operations.every(isBoardOTOperation)) throw new SearError('Invalid Board OT operation.');
    super.checkValidOp(operations);
  }

  /** Applies changes to an unlocked collection after checking all previous values. */
  public static apply(snapshot: BoardNodeCollection, operations: BoardOTOperation[]): BoardNodeCollection {
    const changes = collectChanges(operations);
    for (const [id, { prev }] of changes) {
      const current = snapshot.get(id);
      if (prev === null && current !== null) throw new SearError('Duplicate Board node id.', { id });
      if (prev !== null && current === null) throw new SearError('Unknown Board node.', { id });
      assertSameNode(current, prev, id);
    }
    for (const [id, { value, prev }] of changes) {
      if (sameNode(value, prev)) continue;
      if (value === null) snapshot.delete(id);
      else snapshot.set(value);
    }
    return snapshot;
  }

  /** Appends a sequential change, combining changes to the same stable ID. */
  public static append(destination: BoardOTOperation[], current: BoardOTOperation): void {
    const composed = BoardOT.compose(destination, [current]);
    destination.splice(0, destination.length, ...composed);
  }

  /** Composes sequential changes while preserving each placement's original value. */
  public static compose(first: BoardOTOperation[], second: BoardOTOperation[]): BoardOTOperation[] {
    return [...collectChanges([...first, ...second])].flatMap(([id, { value, prev, kind }]) =>
      sameNode(value, prev) ? [] : [createBoardNodeOTOperation(id, value, prev, kind)],
    );
  }

  /** Reverses changes in application order. */
  public static invert(operations: BoardOTOperation[]): BoardOTOperation[] {
    BoardOT.checkValidOp(operations);
    return [...operations]
      .reverse()
      .map(({ p: [id], bn: { prev, value, kind } }) => createBoardNodeOTOperation(id, prev, value, kind));
  }

  /** Rebases a branch over another branch from the same placement state. */
  public static transform(
    operations: BoardOTOperation[],
    otherOperations: BoardOTOperation[],
    priority: OTTransformPriority,
  ): BoardOTOperation[] {
    const own = collectChanges(operations);
    const other = collectChanges(otherOperations);
    const transformed: BoardOTOperation[] = [];
    for (const [id, change] of own) {
      const concurrent = other.get(id);
      const { kind } = change;
      let { prev, value } = change;
      if (concurrent) {
        assertSameNode(prev, concurrent.prev, id);
        value = resolveConcurrentNode(change, concurrent, priority);
        prev = concurrent.value;
      }
      if (!sameNode(prev, value)) transformed.push(createBoardNodeOTOperation(id, value, prev, kind));
    }
    return transformed;
  }
}

type NodeChange = BoardOTOperation[BoardOTActionName.Node];

function collectChanges(operations: BoardOTOperation[]): Map<string, NodeChange> {
  BoardOT.checkValidOp(operations);
  const changes = new Map<string, NodeChange>();
  for (const {
    p: [id],
    bn: { prev, value, kind },
  } of operations) {
    const existing = changes.get(id);
    if (existing) assertSameNode(existing.value, prev, id);
    changes.set(id, {
      prev: existing ? existing.prev : prev,
      value,
      kind: existing?.kind === BoardOTChangeType.Placement ? BoardOTChangeType.Placement : kind,
    });
  }
  return changes;
}

function assertSameNode(left: BoardNode | null, right: BoardNode | null, id: string): void {
  if (!sameNode(left, right)) throw new SearError('Board OT previous node does not match.', { id });
}

function sameNode(left: BoardNode | null, right: BoardNode | null): boolean {
  return (
    left === right ||
    (!!left &&
      !!right &&
      left.id === right.id &&
      sameBoardResource(left, right) &&
      left.x === right.x &&
      left.y === right.y &&
      left.width === right.width &&
      left.height === right.height &&
      left.zIndex === right.zIndex)
  );
}

function resolveConcurrentNode(
  ownChange: NodeChange,
  otherChange: NodeChange,
  priority: OTTransformPriority,
): BoardNode | null {
  const { prev: base, value: own } = ownChange;
  const { value: other } = otherChange;
  if (sameNode(base, own)) return other;
  if (sameNode(base, other)) return own;
  const winner = priority === OTTransformPriority.LEFT ? own : other;
  // Duplicate additions compete atomically; removing an existing placement wins over changes.
  if (!base) return winner;
  if (!own || !other) return null;
  // A resource replacement invalidates concurrent geometry edits to the original resource.
  const ownReplaces = ownChange.kind === BoardOTChangeType.Placement;
  const otherReplaces = otherChange.kind === BoardOTChangeType.Placement;
  if (ownReplaces || otherReplaces) {
    if (ownReplaces && otherReplaces) return winner;
    return ownReplaces ? own : other;
  }
  const pick = (key: keyof BoardNodeGeometry): number => {
    if (own[key] === base[key]) return other[key];
    if (other[key] === base[key]) return own[key];
    return priority === OTTransformPriority.LEFT ? own[key] : other[key];
  };
  const merged = {
    ...base,
    x: pick('x'),
    y: pick('y'),
    width: pick('width'),
    height: pick('height'),
    zIndex: pick('zIndex'),
  };
  // A combination of individually valid bounds may overflow the finite coordinate space.
  if (!Number.isFinite(merged.x + merged.width) || !Number.isFinite(merged.y + merged.height)) return winner;
  return merged;
}
