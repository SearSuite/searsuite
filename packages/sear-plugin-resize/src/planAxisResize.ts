import { SheetResizeAxis } from './SheetResizeAxis';
import { type SheetDimensionResizeInput } from './SheetResizeDimensionCommands';

/** Plans a shared axis size from a drag, keeping each target's original value for its transaction. */
export function planAxisResize(
  primaryIndex: number,
  initialSizes: ReadonlyMap<number, number>,
  delta: number,
  minimumSize: number,
): SheetDimensionResizeInput[] {
  const primarySize = initialSizes.get(primaryIndex);
  if (primarySize === undefined) return [];
  const size = Math.max(minimumSize, primarySize + delta);
  return [...initialSizes].map(([index, previousSize]) => ({ index, size, previousSize }));
}

/** Returns a selected axis group only when the selection covers the full perpendicular axis. */
export function getSelectedAxisIndices(
  axis: SheetResizeAxis,
  primaryIndex: number,
  start: readonly [number, number],
  end: readonly [number, number],
  shape: readonly [number, number],
): number[] | null {
  const dimension = axis === SheetResizeAxis.Row ? 0 : 1;
  const perpendicular = dimension === 0 ? 1 : 0;
  if (start[perpendicular] !== 0 || end[perpendicular] !== shape[perpendicular] - 1) return null;
  if (primaryIndex < start[dimension] || primaryIndex > end[dimension]) return null;
  return Array.from({ length: end[dimension] - start[dimension] + 1 }, (_, offset) => start[dimension] + offset);
}
