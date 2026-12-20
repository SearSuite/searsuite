import { type DimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';
import { horizontalScrollbarHeight } from '@searsuite/sear-render-node';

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

/** Limits the visible Sheet width while preserving its intrinsic axis dimensions. */
export function constrainEmbeddedSheetSize(size: { readonly width: number; readonly height: number }, availableWidth: number) {
  const width = Math.min(size.width, Math.max(0, availableWidth));
  return { width, height: size.height + (width < size.width ? horizontalScrollbarHeight : 0) };
}
