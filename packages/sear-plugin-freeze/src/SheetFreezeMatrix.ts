import type { CSRMatrixData } from '@searsuite/sear-foundation-common';
import { CSRMatrix } from '@searsuite/sear-domain-matrix';

/** One row with the frozen row and column counts at columns zero and one. */
export class SheetFreezeMatrix extends CSRMatrix<number | null> {
  /** Creates or restores a freeze matrix. */
  public constructor(
    data: Readonly<CSRMatrixData<number | null>> = { data: [], indices: [0, 0], indptr: [] },
    shape: [number, number] = [1, 2],
  ) {
    super(void 0, shape);
    for (let index = data.indices[0] ?? 0; index < (data.indices[1] ?? 0); index += 1) {
      const axis = data.indptr[index];
      const count = data.data[index];
      if (axis !== void 0 && count != null && count > 0) super.addItem(0, axis, count);
    }
  }

  /** Sets a boundary count, removing empty values from sparse storage. */
  public setItem(row: number, column: number, value: number | null): this {
    if (value == null || value === 0) {
      this.removeItem(row, column);
      return this;
    }
    return super.addItem(row, column, value);
  }

  /** Adds a boundary count through the same sparse normalization. */
  public override addItem(row: number, column: number, value: number | null): this {
    return this.setItem(row, column, value);
  }
}
