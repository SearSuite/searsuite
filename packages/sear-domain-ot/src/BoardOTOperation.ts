import { type BoardNode, type BoardNodeGeometry, validateBoardNode } from '@searsuite/sear-domain-board';
import { SearError } from '@searsuite/sear-foundation-error';
import { type OTOperation } from './BaseOT';

/** Compact wire action for a Board placement change. */
export enum BoardOTActionName {
  Node = 'bn',
}

/** Retains replacement intent when an insertion is rebased over another insertion. */
export enum BoardOTChangeType {
  Placement = 'placement',
  Geometry = 'geometry',
}

/** Reversible change to one stable placement ID; null represents absence. */
export interface BoardOTOperation extends OTOperation {
  p: [string];
  [BoardOTActionName.Node]: { value: BoardNode | null; prev: BoardNode | null; kind: BoardOTChangeType };
}

/** Creates a detached, validated placement change. */
export function createBoardNodeOTOperation(
  id: string,
  value: BoardNode | null,
  prev: BoardNode | null,
  kind = value && prev && sameBoardResource(value, prev) ? BoardOTChangeType.Geometry : BoardOTChangeType.Placement,
): BoardOTOperation {
  if (typeof id !== 'string' || !id.trim() || (value === null && prev === null)) {
    throw new SearError('Invalid Board node operation.', { id });
  }
  const next = value === null ? null : validateBoardNode(value);
  const previous = prev === null ? null : validateBoardNode(prev);
  if ((next && next.id !== id) || (previous && previous.id !== id)) {
    throw new SearError('Board node operation id mismatch.', { id });
  }
  if (
    kind !== BoardOTChangeType.Placement &&
    (kind !== BoardOTChangeType.Geometry || !next || !previous || !sameBoardResource(next, previous))
  ) {
    throw new SearError('Invalid Board node change type.', { id, kind });
  }
  return { p: [id], [BoardOTActionName.Node]: { value: next, prev: previous, kind } };
}

/** Inserts a new placement. */
export function createAddBoardNodeOTOperation(node: BoardNode): BoardOTOperation {
  return createBoardNodeOTOperation(node.id, node, null);
}

/** Removes a placement while retaining the information required to restore it. */
export function createRemoveBoardNodeOTOperation(node: BoardNode): BoardOTOperation {
  return createBoardNodeOTOperation(node.id, null, node);
}

/** Updates placement geometry while preserving resource identity. */
export function createUpdateBoardNodeOTOperation(
  node: BoardNode,
  geometry: Partial<BoardNodeGeometry>,
): BoardOTOperation {
  const { x = node.x, y = node.y, width = node.width, height = node.height, zIndex = node.zIndex } = geometry;
  return createBoardNodeOTOperation(node.id, { ...node, x, y, width, height, zIndex }, node);
}

/** Checks the Board wire envelope, matching IDs and valid geometry. */
export function isBoardOTOperation(operation: OTOperation): operation is BoardOTOperation {
  if (!operation || !Array.isArray(operation.p) || operation.p.length !== 1 || !(BoardOTActionName.Node in operation)) {
    return false;
  }
  const change = (operation as BoardOTOperation)[BoardOTActionName.Node];
  if (
    !change ||
    typeof change !== 'object' ||
    !('value' in change) ||
    !('prev' in change) ||
    !('kind' in change) ||
    change.kind === undefined
  )
    return false;
  try {
    createBoardNodeOTOperation(operation.p[0] as string, change.value, change.prev, change.kind);
    return true;
  } catch {
    return false;
  }
}

/** Compares the independently owned source identity of two placements. */
export function sameBoardResource(left: BoardNode, right: BoardNode): boolean {
  return left.type === right.type && left.resourceId === right.resourceId;
}
