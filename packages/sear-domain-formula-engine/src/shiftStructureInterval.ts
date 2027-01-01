import { getStructureChangeAxis } from './getStructureChangeAxis';
import { getStructureChangeKind } from './getStructureChangeKind';
import { shiftStructureCoordinate } from './shiftStructureCoordinate';
import { type StructureChange } from './StructureChange';
import { type StructureChangeAxis } from './StructureChangeAxis';
import { StructureChangeKind } from './StructureChangeKind';

/** Transform one dimension without expanding a whole-axis reference into cells. */
export function shiftStructureInterval(
  start: number,
  end: number,
  fixedStart: boolean,
  fixedEnd: boolean,
  axis: StructureChangeAxis,
  changes: readonly StructureChange[],
): [number, number] | null {
  for (const change of changes) {
    if (getStructureChangeAxis(change) !== axis) continue;
    // A swap within the interval permutes its members without changing the covered coordinates.
    if (!fixedStart && !fixedEnd && 'fromIndex' in change &&
        change.fromIndex >= start && change.fromIndex <= end &&
        change.toIndex >= start && change.toIndex <= end) continue;
    if (!fixedStart && !fixedEnd && 'index' in change && getStructureChangeKind(change) === StructureChangeKind.Delete) {
      // Clip a partially deleted range to the surviving records.
      const { index, count } = change;
      const after = index + count;
      if (index > end) continue;
      if (index <= start && after > end) return null;
      start = after <= start ? start - count : Math.min(start, index);
      end = after > end ? index - 1 : end - count;
      continue;
    }
    const first = shiftStructureCoordinate({ coordinate: start, axis, changes: [change], absolute: fixedStart });
    const last = shiftStructureCoordinate({ coordinate: end, axis, changes: [change], absolute: fixedEnd });
    if (first.deleted || last.deleted) return null;
    start = first.value;
    end = last.value;
  }
  return [Math.min(start, end), Math.max(start, end)];
}
