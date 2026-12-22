import { type DimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';

/** Measured axis boundaries available to sheet and document table presentations. */
export interface MeasuredAxisInsertionGeometry {
  readonly count: number;
  boundary(index: number): number;
  indexAt(coordinate: number): number;
}

/** Either sparse Sheet dimensions or a renderer's measured axis boundaries. */
export type AxisInsertionGeometry = DimensionsCSRMatrix | MeasuredAxisInsertionGeometry;

/** Resolves the closest insertion edge, including both outer axis boundaries. */
export function resolveAxisInsertionBoundary(dimensions: AxisInsertionGeometry, coordinate: number): number {
  const matrix = 'shape' in dimensions;
  const size = matrix ? dimensions.shape[1] : dimensions.count;
  if (size <= 0 || coordinate <= 0) return 0;
  const boundary = (index: number) => matrix
    ? index === 0 ? 0 : dimensions.getDimensionRightBoundaryByIndex(index - 1)
    : dimensions.boundary(index);
  if (coordinate >= boundary(size)) return size;
  const index = matrix ? dimensions.getRightBoundaryColIndexByDimension(coordinate) : dimensions.indexAt(coordinate);
  return coordinate < (boundary(index) + boundary(index + 1)) / 2 ? index : index + 1;
}
