import { createDocNodeId } from '@searsuite/sear-domain-doc';
import { DocBlockIndex, DocBlockLayoutDiff, DocLayoutCache, DocPageMap, computeViewportRange } from '../src';

describe('DocBlockIndex', () => {
  it('matches explicit page and viewport projections across page gaps and visual overhang', () => {
    const tree = DocBlockIndex.from(
      Array.from({ length: 110 }, (_, index) => ({
        id: createDocNodeId('b' + index),
        height: index === 5 ? 150 : 8,
        flowHeight: 10,
      })),
      230,
    );
    const cache = new DocLayoutCache({ lines: [] }, tree);
    const full = new DocLayoutCache({ lines: [] }, cache.blocks);
    const pages = DocPageMap.fromLayoutCache(cache, 40, 5);
    const baseline = DocPageMap.fromLayoutCache(full, 40, 5);
    expect(pages.getPagesInVerticalRange(98, 301)).toEqual(baseline.getPagesInVerticalRange(98, 301));
    expect(pages.getPagesByIndexes([5, 2, 2, -1])).toEqual(baseline.getPagesByIndexes([5, 2, 2, -1]));
    expect(pages.getPageIndexesForBlock(createDocNodeId('b5'))).toEqual(
      baseline.getPageIndexesForBlock(createDocNodeId('b5')),
    );
    expect(pages.pages).toEqual(baseline.pages);
    expect(cache.getBlocksInVerticalRange(190, 203)).toEqual(full.getBlocksInVerticalRange(190, 203));
    const scroll = { getState: () => ({ x: 0, y: 450 }), getShape: () => [120, 80] as const };
    expect(computeViewportRange(scroll, cache, pages)).toEqual(computeViewportRange(scroll, full, baseline));
    expect(Object.isFrozen(pages.pages[0].blockIds)).toBe(true);
  });

  it('preserves old geometry and expands full diffs only when explicitly requested', () => {
    const tree = DocBlockIndex.from(
      Array.from({ length: 1000 }, (_, i) => ({ id: createDocNodeId('p' + i), height: 8, flowHeight: 10 })),
      320,
    );
    const before = new DocLayoutCache({ lines: [] }, tree);
    const next = tree.set(3, { ...tree.metrics(3)!, flowHeight: 16 });
    const after = new DocLayoutCache({ lines: [] }, next);
    const diff = DocBlockLayoutDiff.compare(before, after);
    const window = diff.forBlocks([after.getBlockByIndex(3)!, after.getBlockByIndex(4)!]);
    expect(window.getShiftedEntries().map((e) => e.deltaY)).toEqual([6]);
    expect(diff.getShiftedEntries()).toHaveLength(996);
    expect(tree.metrics(999)).toBe(next.metrics(999));
    expect(before.getBlockByIndex(999)?.rect.y).toBe(9990);
    expect(after.getBlockByIndex(999)?.rect.y).toBe(9996);
    const deleted = new DocLayoutCache({ lines: [] }, next.remove(8));
    expect(DocBlockLayoutDiff.compare(after, deleted).entries.at(-1)?.status).toBe('removed');
  });
});
