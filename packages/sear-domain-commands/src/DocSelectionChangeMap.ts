import { RichDocOT, RichDocOTActionName, type RichDocOTOperation } from '@searsuite/sear-domain-ot';
import {
  docPathsEqual,
  DocSelectionPointType,
  type DocBoundarySelectionPoint,
  type DocNodeRegistry,
  type DocCursorPos,
  type DocSelectionChangeMap,
  type DocSelectionRegistry,
  type DocSelectionState,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import type { DocStep } from './DocStep';

/** Maps logical selections through the same ordered OT operations committed by a Doc transaction. */
export function createDocSelectionChangeMap(
  step: DocStep,
  beforeDocument: RichDocNode[],
  document: RichDocNode[],
): Omit<DocSelectionChangeMap, 'mapCell'> {
  const ops = step.ops;
  const mapPath = (path: readonly number[]): readonly number[] | undefined => mapNodePath(path, ops);
  const mapBoundary = (position: DocBoundarySelectionPoint): DocBoundarySelectionPoint | undefined => {
    const path = mapPath(position.path);
    if (!path) return undefined;
    let offset = position.offset;
    let parent = position.path;
    for (const op of ops) {
      const index = op.p.at(-1);
      if (typeof index === 'number' && docPathsEqual(parent, op.p.slice(0, -1) as number[])) {
        if (RichDocOTActionName.NodeInsert in op && !(RichDocOTActionName.NodeDelete in op) && index < offset) offset++;
        if (RichDocOTActionName.NodeDelete in op && !(RichDocOTActionName.NodeInsert in op) && index < offset) offset--;
        if (RichDocOTActionName.NodeMove in op) {
          if (index < offset) offset--;
          if (op[RichDocOTActionName.NodeMove][0] < offset) offset++;
        }
      }
      parent = mapNodePath(parent, [op]) ?? parent;
    }
    return { ...position, path, offset };
  };
  return {
    beforeDocument,
    afterDocument: document,
    mapPath,
    touchesPath(path) {
      let current = path;
      for (const op of ops) {
        if (current.every((part, depth) => part === op.p[depth])) return true;
        if (
          (RichDocOTActionName.NodeDelete in op || RichDocOTActionName.NodeMove in op) &&
          op.p.every((part, depth) => part === current[depth])
        )
          return true;
        const mapped = mapNodePath(current, [op]);
        if (!mapped) return true;
        current = mapped;
      }
      return false;
    },
    mapText(position) {
      if (step.mapTextPosition) return step.mapTextPosition(position, document);
      const mapped = step.mapTextRange({ anchor: position, head: position }, document).head;
      if (step.mapsTextPaths) return mapped;
      const path = mapPath(mapped.path);
      if (!path) return undefined;
      // Raw OT steps may omit an explicit text mapper; ordinary text commands supply one.
      return { ...mapped, path: [...path] };
    },
    mapBoundary,
    mapBlockRange(parentPath, from, to) {
      const parent = mapPath(parentPath);
      if (!parent) return [];
      if (!ops.some((op) => RichDocOTActionName.NodeMove in op)) {
        const start = mapBoundary({ type: DocSelectionPointType.Boundary, path: parentPath, offset: from });
        const end = mapBoundary({ type: DocSelectionPointType.Boundary, path: parentPath, offset: to });
        return start && end && start.offset < end.offset
          ? [{ parentPath: parent, from: start.offset, to: end.offset }]
          : [];
      }
      // A reordered sibling range can become several disjoint intervals; retain the selected source identities.
      const indices: number[] = [];
      for (let index = from; index < to; index++) {
        const path = mapPath([...parentPath, index]);
        if (path && docPathsEqual(path.slice(0, -1), parent)) indices.push(path.at(-1)!);
      }
      const ranges: { parentPath: readonly number[]; from: number; to: number }[] = [];
      for (const index of indices.sort((a, b) => a - b)) {
        const previous = ranges.at(-1);
        if (previous && previous.to === index) previous.to++;
        else ranges.push({ parentPath: parent, from: index, to: index + 1 });
      }
      return ranges;
    },
  };
}

function mapMovedIndex(index: number, from: number, to: number): number {
  if (index === from) return to;
  if (from < to && index > from && index <= to) return index - 1;
  if (from > to && index >= to && index < from) return index + 1;
  return index;
}

function mapNodePath(path: readonly number[], ops: readonly RichDocOTOperation[]): readonly number[] | undefined {
  const result = [...path];
  for (const op of ops) {
    const depth = op.p.length - 1,
      index = op.p[depth];
    if (
      typeof index !== 'number' ||
      result.length <= depth ||
      !op.p.slice(0, depth).every((part, i) => part === result[i])
    )
      continue;
    if (RichDocOTActionName.NodeInsert in op && RichDocOTActionName.NodeDelete in op) continue;
    if (RichDocOTActionName.NodeInsert in op && result[depth] >= index) result[depth]++;
    else if (RichDocOTActionName.NodeDelete in op) {
      if (result[depth] === index) return undefined;
      if (result[depth] > index) result[depth]--;
    } else if (RichDocOTActionName.NodeMove in op)
      result[depth] = mapMovedIndex(result[depth], index, op[RichDocOTActionName.NodeMove][0]);
  }
  return result;
}

/** Maps all contributed selection types and explicit selection replacements through an ordered transaction. */
export function mapDocSelectionSteps(
  registry: DocSelectionRegistry,
  state: DocSelectionState,
  steps: readonly DocStep[],
  document: RichDocNode[],
  beforeDocument: RichDocNode[],
  nodes: DocNodeRegistry,
): DocSelectionState {
  let result = state;
  let before = beforeDocument;
  // Cell coordinate mapping uses the source and destination grid of each structural change.
  const needsIntermediate =
    registry.requiresDocumentMapping(state) ||
    steps.some((step) => step.selection && registry.requiresDocumentMapping(step.selection));
  for (let index = 0; index < steps.length; index++) {
    const step = steps[index];
    const after =
      needsIntermediate && index < steps.length - 1
        ? step.ops.length
          ? (RichDocOT.applyCopyOnWrite({ type: 'doc', content: before }, step.ops, (schema) =>
              nodes.createShallow(schema),
            ).content as RichDocNode[])
          : before
        : document;
    result = step.selection ?? registry.map(result, createDocSelectionChangeMap(step, before, after));
    before = after;
  }
  return result;
}

/** Provides a mapping step for raw committed OT (e.g. collaboration operations). */
export function createDocSelectionOTStep(ops: RichDocOTOperation[]): DocStep {
  const map = (position: DocCursorPos): DocCursorPos | undefined => {
    let path: readonly number[] = position.path,
      offset = position.offset;
    for (const operation of ops) {
      if (docPathsEqual(path, operation.p.slice(0, -1) as number[])) {
        const index = operation.p.at(-1);
        if (typeof index === 'number') {
          if (RichDocOTActionName.StringInsert in operation && offset >= index)
            offset += operation[RichDocOTActionName.StringInsert].length;
          if (RichDocOTActionName.StringDelete in operation && offset > index)
            offset = Math.max(index, offset - operation[RichDocOTActionName.StringDelete].length);
        }
      }
      const mapped = mapNodePath(path, [operation]);
      if (!mapped) return undefined;
      path = mapped;
    }
    return { ...position, path: [...path], offset };
  };
  return {
    ops,
    mapsTextPaths: true,
    mapTextPosition: map,
    mapTextRange(range) {
      return { anchor: map(range.anchor) ?? range.anchor, head: map(range.head) ?? range.head };
    },
  };
}
