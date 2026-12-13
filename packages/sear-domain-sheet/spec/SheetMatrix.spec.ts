import { createUpdateCellOTOperation, MatrixOT } from '@searsuite/sear-domain-ot';
import { SheetMatrix, type CellMatrixElement } from '../src/SheetMatrix';
import { CSRMatrix } from '@searsuite/sear-domain-matrix';

describe('SheetMatrix cell batches', () => {
  afterEach(() => jest.restoreAllMocks());
  const cell = (value: number): CellMatrixElement => ({ type: 'number', value } as CellMatrixElement);
  it('preserves ordered replay for repeated coordinates, mixed order and subscribed matrices', () => {
    const matrix = new SheetMatrix(undefined, [64, 4]);
    const ops = Array.from({ length: 64 }, (_, i) => createUpdateCellOTOperation([i, 0], cell(i), null));
    const reordered = [...ops, createUpdateCellOTOperation([0, 0], cell(100), cell(0))];
    expect(matrix.tryApplyCellUpdates(reordered)).toBe(false);
    expect(matrix.getItem(5, 0)).toBeNull();
    MatrixOT.apply(matrix, reordered);
    expect(matrix.getItem(0, 0)).toEqual(cell(100));
    MatrixOT.apply(matrix, MatrixOT.invert(reordered));
    expect(matrix.getItem(0, 0)).toBeNull();
    const listener = jest.fn();
    matrix.addListener(listener);
    MatrixOT.apply(matrix, ops);
    expect(listener).toHaveBeenCalledTimes(ops.length);
  });

  it('matches sequential writes with existing sparse values across row boundaries', () => {
    const matrix = new SheetMatrix(undefined, [120, 50]);
    const reference = matrix.clone();
    for (let step = 0; step < 8; step++) {
      const ops = [];
      for (let i = step; i < 6000; i += 11 + step) {
        const row = Math.floor(i / 50);
        const col = i % 50;
        const value = (i + step) % 3 ? cell(i + step) : null;
        ops.push(createUpdateCellOTOperation([row, col], value, reference.getItem(row, col)));
        if (value) reference.addItem(row, col, value);
        else reference.removeItem(row, col);
      }
      MatrixOT.apply(matrix, step % 2 ? ops.reverse() : ops);
      expect(matrix).toEqual(reference);
    }
  });

  it('merges sparse inserts, replacements and deletions without shifting all row pointers per cell', () => {
    const matrix = new SheetMatrix(undefined, [10000, 8]);
    matrix.addItem(0, 0, cell(9)).addItem(9999, 7, cell(11));
    for (let i = 0; i < 100; i++) matrix.addItem(i, 2, cell(i));
    const operations = Array.from({ length: 300 }, (_, i) => {
      const row = Math.floor(i / 3);
      const col = (i % 3) + 1;
      return createUpdateCellOTOperation([row, col], i % 4 ? cell(i + 100) : null, matrix.getItem(row, col));
    });
    const add = jest.spyOn(CSRMatrix.prototype, 'addItem');
    const remove = jest.spyOn(CSRMatrix.prototype, 'removeItem');
    MatrixOT.apply(matrix, operations);
    for (const { p, uc } of operations) expect(matrix.getItem(p[0], p[1])).toEqual(uc.value);
    MatrixOT.apply(matrix, MatrixOT.invert(operations));
    for (const { p, uc } of operations) expect(matrix.getItem(p[0], p[1])).toEqual(uc.prev);
    expect(matrix.getItem(0, 0)).toEqual(cell(9));
    expect(matrix.getItem(9999, 7)).toEqual(cell(11));
    expect(add).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    matrix.lockMutations();
    expect(() => MatrixOT.apply(matrix, operations)).toThrow();
  });
});
