/** A contiguous insertion or deletion at a zero-based logical axis position. */
export interface AxisChange {
  /** Insertion boundary or first removed index. */
  readonly index: number;
  /** Positive for insertion, negative for deletion, and zero for an unchanged axis. */
  readonly delta: number;
}

/** Maps an existing coordinate to the changed axis, or returns undefined if it was removed. */
export function projectAxisIndex(index: number, change: AxisChange): number | undefined {
  if (index < change.index) return index;
  if (change.delta < 0 && index < change.index - change.delta) return undefined;
  return index + change.delta;
}

/**
 * Projects a half-open interval through an axis edit. An insertion strictly inside
 * extends its extent, and a deletion contracts it to the surviving positions.
 * A completely removed interval has equal bounds.
 */
export function projectAxisInterval(start: number, end: number, change: AxisChange): [number, number] {
  if (change.delta >= 0) {
    if (change.index <= start) return [start + change.delta, end + change.delta];
    if (change.index < end) return [start, end + change.delta];
    return [start, end];
  }
  const boundary = (value: number) => value - Math.min(-change.delta, Math.max(0, value - change.index));
  return [boundary(start), boundary(end)];
}
