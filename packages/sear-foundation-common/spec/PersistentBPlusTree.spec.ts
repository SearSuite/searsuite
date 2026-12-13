import { PersistentBPlusTree } from '../src';

describe('PersistentBPlusTree', () => {
  it('exposes frozen leaves and shares untouched chunks across edits', () => {
    const tree = PersistentBPlusTree.from(Array.from({ length: 100 }, (_, i) => i), () => 1);
    const before = [...tree.leaves()];
    const after = [...tree.set(0, -1).leaves()];
    expect(Object.isFrozen(before[0])).toBe(true);
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).toBe(before[1]);
    expect(after.flat()).toEqual([-1, ...before.flat().slice(1)]);
  });

  it('keeps old ranks and prefix sums across splits, redistributions, merges and root collapse', () => {
    const values = Array.from({ length: 1100 }, (_, i) => 1 + (i % 7) / 4);
    const original = PersistentBPlusTree.from(values, (value) => value);
    const total = original.totalWeight;
    let version = original;
    for (let i = 0; i < 500; i++) {
      const index = (i * 73) % (values.length + 1);
      values.splice(index, 0, 4);
      version = version.insert(index, 4);
    }
    version = version.set(17, 9);
    values[17] = 9;
    const retained = version;
    const check = () => {
      let offset = 0;
      expect(version.length).toBe(values.length);
      for (const [index, value] of values.entries()) {
        expect(version.at(index)).toEqual({ offset, value });
        expect(version.findIndexAt(offset)).toBe(index);
        offset += value;
      }
      expect(version.totalWeight).toBe(offset);
      expect(version.findIndexAt(offset)).toBe(values.length - 1);
    };
    check();
    while (values.length) {
      const rank = values.length % 2 ? 0 : Math.floor(values.length / 2);
      values.splice(rank, 1);
      version = version.remove(rank);
      if (values.length % 300 === 0) check();
    }
    expect(original.totalWeight).toBe(total);
    expect(original.length).toBe(1100);
    expect(retained.at(17)?.value).toBe(9);
    expect(version.insert(0, 2).at(0)).toEqual({ value: 2, offset: 0 });
    expect(version.remove(0)).toBe(version);
    expect(version.at(-1)).toBeUndefined();
  });

  it('prunes distant nodes, includes overhang and only copies the changed path', () => {
    const weight = jest.fn((value: number) => value);
    const tree = PersistentBPlusTree.from<number>(
      Array.from({ length: 66668 }, (_, i) => (i === 0 ? 2 : 1)),
      weight,
      (v) => (v === 2 ? 4000 : 1),
    );
    weight.mockClear();
    const edited = tree.set(35000, 5);
    expect(weight.mock.calls.length).toBeLessThan(100);
    expect(edited.totalWeight - tree.totalWeight).toBe(4);
    const ranks: number[] = [];
    tree.forEachInRange(3001, 3004, (_, i) => ranks.push(i));
    expect(ranks).toEqual([0, 3000, 3001, 3002]);
    expect(weight.mock.calls.length).toBeLessThan(200);
    expect(tree.set(0, 2)).toBe(tree);
    expect(tree.findIndexAt(-1)).toBe(0);
  });
});
