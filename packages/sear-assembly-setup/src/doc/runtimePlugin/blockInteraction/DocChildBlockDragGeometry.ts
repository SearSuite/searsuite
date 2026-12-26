import { docPathsEqual } from '@searsuite/sear-domain-doc';
import { type DocChildBlockLayout, type DocBlockLayout, type DocLayoutRect } from '@searsuite/sear-domain-editor';
import { type CoordinatePoint } from '@searsuite/sear-render-context';

interface Row {
  readonly child: DocChildBlockLayout;
  readonly top: number;
  readonly center: number;
}

/** Pre-edit insertion address and the measured area reserved for the lifted subtree. */
export interface DocChildDrop {
  readonly level: number;
  readonly parent: readonly number[];
  readonly boundary: number;
  readonly gap: DocLayoutRect;
}

/** Hit-tests the unmodified flow. Descendants move with their owner and cannot be its destination. */
export function projectChildDrop(
  blocks: readonly DocBlockLayout[], source: DocBlockLayout, owner: DocChildBlockLayout,
  point: CoordinatePoint, grab: CoordinatePoint,
): DocChildDrop | undefined {
  const parent = owner.path.slice(0, -1);
  const rank = owner.path.at(-1)!;
  const spacing = owner.spacing ?? 0;
  const root = blocks.find((block) => point.y >= block.rect.y - spacing / 2 &&
    point.y < block.rect.y + block.rect.height + spacing / 2);
  const rows: Row[] = [];
  const top = root?.rect.y ?? 0;
  for (const child of root?.handles ?? []) {
    if (owner.path.every((value, level) => child.path[level] === value)) continue;
    rows.push({ child, top: top + child.y, center: top + child.centerY });
  }
  const left = point.x - grab.x;
  const step = owner.indent ?? 0;
  const horizontal = Math.abs(point.y - grab.y - source.rect.y - owner.y) < (owner.centerY - owner.y);
  const reverse = [...rows].reverse();
  const previous = reverse.find((row) => row.center <= point.y);
  const row = reverse.find((entry) => point.y >= entry.top - spacing / 2) ?? rows[0];
  const outward = step > 0 && left < -step / 2;
  if (!root?.handles?.length || outward) {
    const after = blocks.find((block) => point.y < block.rect.y + block.rect.height / 2);
    const last = blocks.at(-1);
    if (!last) return;
    const boundary = after?.index ?? last.index + 1;
    return { level: 0, parent: [], boundary, gap: {
      x: 0, y: after?.rect.y ?? last.rect.y + last.flowHeight,
      width: source.rect.width, height: owner.height,
    } };
  }
  if (!row) return;
  let reference = row;
  // Each visible ancestor defines a possible lane. The grab point is in the handle gutter.
  while (left < reference.child.x - step / 2) {
    const ancestor = reference.child.path.slice(0, -2);
    const upper = rows.find((entry) => docPathsEqual(entry.child.path, ancestor));
    if (!upper) break;
    reference = upper;
  }
  const child = reference.child;
  let target = child.path.slice(0, -1);
  let boundary = child.path.at(-1)! + Number(point.y >= reference.center);
  let x = child.x;
  let level = child.level ?? 1;
  let y = point.y < reference.center ? reference.top : reference.top + child.height + spacing;
  const local = left - child.x;
  const deeper = previous && step > 0 && local >= step / 2 &&
    (horizontal || point.x <= child.x + step || point.x >= child.x + step * 3);
  if (deeper && previous.child.x === child.x) {
    const host = previous.child;
    level = (host.level ?? 1) + 1;
    const nested = rows.filter(({ child }) => child.path.length === host.path.length + 2 &&
      host.path.every((part, level) => child.path[level] === part));
    const end = nested.at(-1);
    target = end?.child.path.slice(0, -1) ?? [...host.path];
    boundary = end ? end.child.path.at(-1)! + 1 : 0;
    x = end?.child.x ?? host.x + (host.indent ?? step);
    y = previous.top + host.height + spacing;
  }
  if (docPathsEqual(target, parent) && (boundary === rank || boundary === rank + 1)) return;
  return { level, parent: target, boundary, gap: { x, y, width: Math.max(1, root.rect.width - x), height: owner.height } };
}
