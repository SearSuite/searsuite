import { sheetDataRegion } from '../src/SheetDataRegion';
import { CellType, type CellMatrixElement } from '@searsuite/sear-domain-cell-types';
import { findSheetSelectionMatches } from '../src/findSheetSelectionMatches';
import { summarizeSelection } from '../src/SheetSelectionStats';
import { selectedAxisIntervals, visibleSelectionRanges } from '../src/selectionIntervals';

const visibility = { active: true, version: 1, isRowFiltered: (row: number) => [0, 2, 3, 7].includes(row) };
const range = (top: number, bottom: number, left = 0, right = 1) => ({
  anchor: [top, left] as [number, number], focus: [bottom, right] as [number, number],
});

describe('visible selection operations', () => {
  it('splits at leading, trailing and consecutive hidden rows without losing columns', () => {
    const ranges = [range(0, 7, 2, 4), range(2, 3)];
    expect(visibleSelectionRanges(ranges, visibility)).toEqual([range(1, 1, 2, 4), range(4, 6, 2, 4)]);
    expect(visibleSelectionRanges(ranges, null)).toEqual(ranges);
    expect(visibleSelectionRanges([range(0, 4)], visibility)).toEqual([range(1, 1), range(4, 4)]);
  });

  it('coalesces duplicates and adjacent intervals before deleting from the high end', () => {
    const ranges = [range(8, 9, 7, 8), range(1, 4), range(2, 3), range(5, 6, 1, 4)];
    expect(selectedAxisIntervals(ranges, 0)).toEqual([{ index: 8, count: 2 }, { index: 1, count: 6 }]);
    expect(selectedAxisIntervals(ranges, 1)).toEqual([{ index: 7, count: 2 }, { index: 0, count: 5 }]);
    expect(selectedAxisIntervals([], 0)).toEqual([]);
  });
});

describe('sparse selection queries', () => {
  const cells: CellMatrixElement[] = [
    { type: CellType.Number, value: 900 },
    { type: CellType.Formula, formula: '=SEQUENCE(2,2)' },
    { type: CellType.Empty },
    { type: CellType.Empty },
    { type: CellType.String, value: '' },
    { type: CellType.String, value: 'x' },
    { type: CellType.Number, value: 7 },
  ];
  const data = {
    shape: [1048576, 16384],
    getItem: (row: number, col: number) => col === 0 ? cells[row] ?? null : null,
    forEachStored(visit: (value: CellMatrixElement, row: number, col: number) => void) {
      cells.forEach((cell, row) => visit(cell, row, 0));
    },
  };
  it('searches only the requested rectangle even when selected backwards', () => {
    const selection = range(3, 0, 0, 0);
    const projected = (row: number) => row === 2;
    expect(findSheetSelectionMatches('blanks', selection, data, projected)).toEqual([[3, 0]]);
    expect(findSheetSelectionMatches('constants', selection, data, projected)).toEqual([[0, 0]]);
    expect(findSheetSelectionMatches('formulas', selection, data, projected)).toEqual([[1, 0]]);
    expect(findSheetSelectionMatches('formulas', range(3, 4), data, projected)).toEqual('No matching cells found.');
    expect(findSheetSelectionMatches('blanks', range(1, 1, 0, 0), data, projected)).toEqual([[3, 0]]);
  });

  it('BUG-1438 scopes a one-cell blank search to the used area regardless of starting corner', () => {
    expect(findSheetSelectionMatches('blanks', range(6, 6, 0, 0), data, row => row === 2)).toEqual([[3, 0]]);
  });

  it('BUG-1436 uses the union of all explicit areas and counts each coordinate once', () => {
    const areas = [range(0, 3, 0, 0), range(2, 3, 0, 0), range(6, 6, 0, 0)];
    expect(findSheetSelectionMatches('constants', areas, data, () => false)).toEqual([[0, 0], [6, 0]]);
    expect(findSheetSelectionMatches('blanks', areas, data, () => false)).toEqual([[2, 0], [3, 0]]);
  });

  it('rejects a huge blank search before accessing any cells', () => {
    const getItem = jest.fn();
    expect(findSheetSelectionMatches('blanks', range(0, 1048575), { ...data, getItem }, () => false))
      .toMatch(/too large/);
    expect(getItem).not.toHaveBeenCalled();
  });

  it('counts a calculated anchor, a visible projection and overlapping stored cells just once', () => {
    const bounds = { start: [0, 0], end: [6, 1] } as const;
    const result = summarizeSelection([bounds, bounds], {
      ...data,
      forEachStoredInRange: (_top, _left, _bottom, _right, visit) => data.forEachStored(visit),
    }, {
      getFormulaResult: (_row, col) => col === 0 ? [[1, 2]] : 2,
      forEachFormulaResultInRange(_top, _left, _bottom, _right, visit) {
        visit(1, 0);
        visit(1, 1);
        visit(2, 1);
      },
    }, visibility);
    expect(result).toEqual({ sum: 10, numericCount: 3, nonEmptyCount: 4 });
  });
});

describe('current data region', () => {
  const cells = {
    shape: [12, 8],
    getItem: (r: number, c: number) => (r < 3 && c < 3 && !(r === 1 && c === 1)) || c === 4
      ? { type: CellType.Number, value: 1 } : null,
  };
  it('BUG-1435 includes a surrounded hole but does not bridge a separator column', () => {
    expect(sheetDataRegion(cells, [1, 1], undefined)).toEqual({ start: [0, 0], end: [2, 2] });
    expect(sheetDataRegion(cells, [1, 3], undefined)).toBeNull();
  });
  it('BUG-1440 includes projected values including zero in the current block', () => {
    const result = { getFormulaResult: (r: number, c: number) => r < 2 && c < 2 ? 0 : undefined };
    expect(sheetDataRegion({ ...cells, getItem: () => null }, [1, 1], result)).toEqual({ start: [0, 0], end: [1, 1] });
  });
});
