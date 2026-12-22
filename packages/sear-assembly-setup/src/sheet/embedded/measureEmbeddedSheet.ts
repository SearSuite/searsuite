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


/** Reads a finite embedded grid's axis boundaries and chrome using its own measured dimensions. */
export function readEmbeddedSheetGridGeometry(
  rows: DimensionsCSRMatrix,
  columns: DimensionsCSRMatrix,
  header: Readonly<{ x: number; y: number }>,
  availableWidth: number,
  offsetX: number,
) {
  const size = measureEmbeddedSheet(rows, columns, header);
  const viewport = constrainEmbeddedSheetSize(size, availableWidth);
  const axis = (sizes: DimensionsCSRMatrix) => ({
    count: sizes.shape[1],
    defaultSize: sizes.getDefaultValue() ?? 1,
    boundary: (count: number) => count === 0 ? 0 : sizes.getDimensionRightBoundaryByIndex(count - 1),
  });
  return {
    body: { x: header.x, y: header.y, width: Math.max(0, viewport.width - header.x), height: size.height - header.y },
    rowHeader: { x: 0, y: header.y, width: header.x, height: size.height - header.y },
    columnHeader: { x: header.x, y: 0, width: Math.max(0, viewport.width - header.x), height: header.y },
    blockHeight: viewport.height,
    rowHandleX: header.x / 2,
    columnHandleY: header.y / 2,
    offsetX: Math.max(0, Math.min(size.width - viewport.width, offsetX)),
    rows: axis(rows),
    columns: axis(columns),
  };
}
