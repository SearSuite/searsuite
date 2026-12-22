import { projectAxisIndex, projectAxisInterval, Rect } from '../src';

describe('logical axis changes', () => {
  it('shifts surviving indexes, discards removed indexes and preserves positions before an edit', () => {
    expect([0, 1, 2, 3, 4].map((index) => projectAxisIndex(index, { index: 2, delta: 3 })))
      .toEqual([0, 1, 5, 6, 7]);
    expect([0, 1, 2, 3, 4].map((index) => projectAxisIndex(index, { index: 1, delta: -3 })))
      .toEqual([0, undefined, undefined, undefined, 1]);
    expect(projectAxisIndex(6, { index: 0, delta: 0 })).toBe(6);
  });

  it.each([
    { index: 0, delta: 2 }, { index: 2, delta: 2 }, { index: 3, delta: 2 },
    { index: 5, delta: 2 }, { index: 0, delta: -2 }, { index: 1, delta: -3 },
    { index: 2, delta: -3 }, { index: 3, delta: -4 }, { index: 5, delta: -2 },
    { index: 0, delta: 0 },
  ])('matches the existing Rect row and column edits for %o', (change) => {
    const expected = projectAxisInterval(2, 5, change);
    const rect = new Rect([[2, 2], [4, 4]]);
    for (let n = 0; n < Math.abs(change.delta); n++) {
      if (change.delta > 0) {
        rect.addRow(change.index);
        rect.addCol(change.index);
      } else {
        rect.removeRow(change.index);
        rect.removeCol(change.index);
      }
    }
    expect(rect.shape).toEqual([[expected[0], expected[0]], [expected[1] - 1, expected[1] - 1]]);
  });

  it('retains a surviving span and collapses a fully removed interval', () => {
    expect(projectAxisInterval(2, 6, { index: 4, delta: 2 })).toEqual([2, 8]);
    expect(projectAxisInterval(2, 6, { index: 2, delta: -2 })).toEqual([2, 4]);
    expect(projectAxisInterval(2, 6, { index: 1, delta: -6 })).toEqual([1, 1]);
    expect(projectAxisInterval(2, 6, { index: 6, delta: 2 })).toEqual([2, 6]);
  });
});
