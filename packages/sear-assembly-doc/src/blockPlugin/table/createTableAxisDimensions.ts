import { type TableAxisCSR } from '@searsuite/sear-domain-doc';
import { DimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';
import { SearError } from '@searsuite/sear-foundation-error';

/** Restores a detached dimension matrix from a Doc table's persisted CSR axis. */
export function createTableAxisDimensions(data: TableAxisCSR | undefined, count: number, defaultSize: number): DimensionsCSRMatrix {
  if (data && (data.shape[0] !== 1 || data.shape[1] !== count)) {
    throw new SearError('Table dimensions must match the table shape.', { shape: data.shape, count });
  }
  const matrix = new DimensionsCSRMatrix(
    data ? { data: [...data.data], indices: [...data.indices], indptr: [...data.indptr] } : undefined,
    [1, count],
  );
  matrix.setDefaultValue(data?.defaultValue ?? defaultSize);
  return matrix;
}
