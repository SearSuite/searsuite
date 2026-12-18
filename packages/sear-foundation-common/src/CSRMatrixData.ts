/** Shared storage contract for a compressed sparse row matrix. */
export interface CSRMatrixData<T> {
  /** Values stored by the sparse matrix. */
  data: T[];
  /** Offsets to the start of each matrix row in the stored value array. */
  indices: number[];
  /** Column coordinates of the stored values. */
  indptr: number[];
}
