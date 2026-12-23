import { createDocTextSelectionState } from '@searsuite/sear-domain-doc';
import { DocBlockMovePlan, readDocRootBlockMoveRanges } from '../src/blockInteraction/DocBlockMovePlan';

it('collects all root blocks covered by selected prose in either direction', () => {
  const first = { path: [1, 0], offset: 2 };
  const last = { path: [3, 0], offset: 0 };
  for (const [anchor, head] of [[first, last], [last, first]]) {
    expect(readDocRootBlockMoveRanges(createDocTextSelectionState({ anchor, head }).selections, 5))
      .toEqual([{ from: 1, to: 3 }]);
  }
});

it('maps and moves contiguous or disjoint blocks in document order at every drop boundary', () => {
  const document = [0, 1, 2, 3, 4, 5];
  for (let mask = 1; mask < 1 << document.length; mask++) {
    const selected = document.filter((index) => mask & (1 << index));
    const ranges: { from: number; to: number }[] = [];
    for (const index of selected) {
      const last = ranges.at(-1);
      if (last?.to === index) last.to++;
      else ranges.push({ from: index, to: index + 1 });
    }
    for (let boundary = 0; boundary <= document.length; boundary++) {
      const plan = new DocBlockMovePlan(ranges, boundary);
      const expected = [
        ...document.slice(0, boundary).filter((index) => !selected.includes(index)),
        ...selected,
        ...document.slice(boundary).filter((index) => !selected.includes(index)),
      ];
      const moved = [...document];
      for (const { from, to } of plan.moves()) moved.splice(to, 0, ...moved.splice(from, 1));
      expect(moved).toEqual(expected);
      expect(document.map((index) => plan.mapIndex(index))).toEqual(document.map((index) => expected.indexOf(index)));
    }
  }
});
