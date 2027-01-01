import type { SheetRowVisibility } from '@searsuite/sear-domain-sheet';

type Range = { anchor: [number, number]; focus: [number, number] };

/** Partitions an explicit selection into contiguous visible row intervals. */
export function visibleSelectionRanges(ranges: Range[], visibility: SheetRowVisibility | null): Range[] {
  if (!visibility?.active) return ranges;
  const result: Range[] = [];
  for (const { anchor, focus } of ranges) {
    let first = anchor[0];
    for (let row = first; row <= focus[0]; row++) {
      if (!visibility.isRowFiltered(row)) continue;
      if (first < row) result.push({ anchor: [first, anchor[1]], focus: [row - 1, focus[1]] });
      first = row + 1;
    }
    if (first <= focus[0]) result.push({ anchor: [first, anchor[1]], focus: [focus[0], focus[1]] });
  }
  return result;
}

/** Delete high indexes first so lower selections keep their original coordinates. */
export function selectedAxisIntervals(ranges: Range[], axis: 0 | 1) {
  const sorted = ranges.map(({ anchor, focus }) => ({ index: anchor[axis], count: focus[axis] - anchor[axis] + 1 }))
    .sort((a, b) => a.index - b.index);
  const intervals: typeof sorted = [];
  for (const next of sorted) {
    const prior = intervals[intervals.length - 1];
    if (prior && next.index <= prior.index + prior.count)
      prior.count = Math.max(prior.count, next.index + next.count - prior.index);
    else intervals.push(next);
  }
  return intervals.reverse();
}
