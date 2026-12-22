import { type DocTableGridAxisGeometry } from './DocTableViewProtocol';

/** Returns the closest cell boundary after moving a logical trailing edge. */
export function tableSizeAtDelta(axis: DocTableGridAxisGeometry, delta: number): number {
  const end = axis.boundary(axis.count);
  const target = end + delta;
  if (target >= end) return axis.count + Math.round(delta / Math.max(1, axis.defaultSize));
  let lo = 1,
    hi = axis.count;
  while (lo < hi) {
    const middle = Math.floor((lo + hi) / 2);
    if (axis.boundary(middle) < target) lo = middle + 1;
    else hi = middle;
  }
  if (lo <= 1) return 1;
  return target - axis.boundary(lo - 1) < axis.boundary(lo) - target ? lo - 1 : lo;
}
