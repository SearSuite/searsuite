import { CSRMatrix } from '@searsuite/sear-domain-matrix';
import { type SheetCellBorder } from './SheetCellBorder';
import { cloneCellBorder } from './CellBorderValidation';

/** Serialized sparse border entries. */
export interface CellBorderMatrixData {
  readonly data: (SheetCellBorder | null)[];
  readonly indices: number[];
  readonly indptr: number[];
}

/** Feature-owned sparse matrix; empty edge records are represented by absence. */
export class CellBorderMatrix extends CSRMatrix<SheetCellBorder | null> {
  public constructor(
    data: CellBorderMatrixData = { data: [], indices: [0], indptr: [] },
    shape: [number, number] = [0, 0],
  ) {
    super(void 0, shape);
    const copies = new WeakMap<SheetCellBorder, SheetCellBorder>();
    for (let row = 0; row < shape[0]; row++) {
      const start = data.indices[row] ?? 0;
      const end = data.indices[row + 1] ?? start;
      const entries = new Map<number, SheetCellBorder>();
      for (let i = start; i < end; i++) {
        const column = data.indptr[i];
        if (column === undefined) continue;
        this.isOutOfBounds(row, column);
        const value = data.data[i];
        const border = value ? copies.get(value) ?? immutableBorder(value) : null;
        if (value && border) {
          copies.set(value, border);
          entries.set(column, border);
        } else {
          entries.delete(column);
        }
      }
      for (const column of [...entries.keys()].sort((a, b) => a - b)) {
        this.indptr.push(column);
        this.data.push(entries.get(column)!);
      }
      this.indices[row + 1] = this.data.length;
    }
  }
  /** Stores an isolated edge record or clears its sparse entry. */
  public setItem(row: number, column: number, value: SheetCellBorder | null): this {
    const border = immutableBorder(value);
    if (border === null) {
      this.removeItem(row, column);
      return this;
    }
    return super.addItem(row, column, border);
  }
  public override addItem(row: number, column: number, value: SheetCellBorder | null): this {
    return this.setItem(row, column, value);
  }
  public override getItem(row: number, column: number): SheetCellBorder | null {
    return cloneCellBorder(super.getItem(row, column));
  }
}

function immutableBorder(value: SheetCellBorder | null): SheetCellBorder | null {
  const border = cloneCellBorder(value);
  if (!border) return null;
  for (const edge of Object.values(border)) Object.freeze(edge);
  return Object.freeze(border);
}
