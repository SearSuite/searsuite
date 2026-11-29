import { cellKey } from '../src/cellKey';
import { fromCellKey } from '../src/fromCellKey';

describe('cellKey / fromCellKey', () => {
  it('encodes and decodes (0,0)', () => {
    const key = cellKey(0, 0);
    expect(fromCellKey(key)).toEqual([0, 0]);
  });

  it('encodes and decodes (100, 50)', () => {
    const key = cellKey(100, 50);
    expect(fromCellKey(key)).toEqual([100, 50]);
  });

  it('encodes and decodes large coordinates', () => {
    const key = cellKey(1048575, 16383);
    expect(fromCellKey(key)).toEqual([1048575, 16383]);
  });

  it('produces unique keys for different coordinates', () => {
    const k1 = cellKey(0, 0);
    const k2 = cellKey(0, 1);
    const k3 = cellKey(1, 0);
    expect(k1).not.toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k2).not.toBe(k3);
  });
});
