import { type DimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';

/** Measures the actual Sheet axes and its header space. */
export function measureEmbeddedSheet(
  rows: DimensionsCSRMatrix,
  columns: DimensionsCSRMatrix,
  offset: Readonly<{ x: number; y: number }>,
) {
  return {
    width: offset.x + (columns.shape[1] ? columns.getDimensionRightBoundaryByIndex(columns.shape[1] - 1) : 0),
    height: offset.y + (rows.shape[1] ? rows.getDimensionRightBoundaryByIndex(rows.shape[1] - 1) : 0),
  };
}
