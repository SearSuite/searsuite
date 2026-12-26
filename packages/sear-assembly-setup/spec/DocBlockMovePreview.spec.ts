import { type DocBlockLayout, type DocChildBlockLayout } from '@searsuite/sear-domain-editor';
import { createDocNodeId } from '@searsuite/sear-domain-doc';
import { DocBlockMoveMotion, docBlockDragEdgeScrollDelta } from '../src/doc/runtimePlugin/blockInteraction/DocBlockMovePreview';
import { DocBlockDragGeometry } from '../src/doc/runtimePlugin/blockInteraction/DocBlockDragGeometry';
import { projectChildDrop } from '../src/doc/runtimePlugin/blockInteraction/DocChildBlockDragGeometry';

const blocks: DocBlockLayout[] = [
  { y: 0, height: 20, flowHeight: 28 },
  { y: 28, height: 80, flowHeight: 92 },
  { y: 120, height: 30, flowHeight: 30 },
].map(({ y, height, flowHeight }, index) => ({
  id: createDocNodeId(`block-${index}`),
  index,
  rect: { x: 0, y, width: 120, height },
  lineStart: 0,
  lineEnd: 0,
  flowHeight,
}));
const layout = {
  getBlockByIndex: (index: number) => blocks[index] ?? null,
  getBlocksInVerticalRange: (top: number, bottom: number) => blocks.filter(({ rect }) => rect.y < bottom && rect.y + rect.height > top),
};

function projectedTops(ranges: readonly { from: number; to: number }[], boundary: number): number[] {
  const geometry = new DocBlockDragGeometry(layout, ranges);
  return blocks.map((block) => {
    const packed = geometry.packedTop(block);
    return packed === undefined ? block.rect.y + geometry.displacement(block, boundary) : geometry.slotTop(boundary)! + packed;
  });
}

describe('Doc block move preview', () => {
  it('scrolls at either vertical edge only while the captured pointer stays inside the viewport', () => {
    const deltaAt = (x: number, y: number) => docBlockDragEdgeScrollDelta({ pointerId: 1, point: { x, y }, width: 320, height: 180 });
    expect(deltaAt(100, 6)).toBeLessThan(0);
    expect(deltaAt(100, 174)).toBeGreaterThan(0);
    expect(deltaAt(100, 90)).toBe(0);
    expect(deltaAt(321, 174)).toBe(0);
    expect(deltaAt(100, 181)).toBe(0);
  });

  it('moves a taller block upward and pushes the intervening block down by its full flow height', () => {
    expect(projectedTops([{ from: 1, to: 2 }], 0)).toEqual([92, 0, 120]);
  });

  it('moves a block below the last block and closes the space it left behind', () => {
    expect(projectedTops([{ from: 0, to: 1 }], 3)).toEqual([122, 0, 92]);
  });

  it('packs disjoint blocks into one slot and materializes only the visible portion of the lift', () => {
    const ranges = [{ from: 0, to: 1 }, { from: 2, to: 3 }];
    const geometry = new DocBlockDragGeometry(layout, ranges);
    expect(geometry.height).toBe(58);
    expect(geometry.visibleIndexes(24, 43)).toEqual([2]);
    expect(projectedTops(ranges, 3)).toEqual([92, 0, 120]);
  });

  it('eases both coordinates and reverses from the current position', () => {
    const from = { x: 64, y: 0 };
    const to = { x: 0, y: 80 };
    const outward = new DocBlockMoveMotion(0, 200, new Map([[1, { from, to }]]));
    expect(outward.sample(1, 0)).toEqual(from);
    const midway = outward.sample(1, 100);
    expect(midway).toEqual({ x: 8, y: 70 });
    const inward = new DocBlockMoveMotion(100, 200, new Map([[1, { from: midway, to: from }]]));
    expect(inward.sample(1, 100)).toEqual(midway);
    expect(inward.sample(1, 200)).toEqual({ x: 57, y: 8.75 });
    expect(inward.sample(1, 300)).toEqual(from);
    expect(inward.isAnimating(300)).toBe(false);
    expect(inward.sample(2, 200, { x: 0, y: 7 })).toEqual({ x: 0, y: 7 });
  });
});


describe('child drop projection in measured document coordinates', () => {
  const row = (path: number[], y: number, height = 20): DocChildBlockLayout => ({
    path, id: createDocNodeId(path.join('.')), x: path.length === 2 ? 0 : 30, y, centerY: y + 10,
    width: 120, height, spacing: 8, indent: 30, level: path.length / 2,
  });
  const parent = row([1, 0], 0, 48);
  const nested = row([1, 0, 1, 0], 28);
  const last = row([1, 1], 56);
  const group = { ...blocks[1], handles: [parent, nested, last] };
  const scene = [blocks[0], group, blocks[2]];
  const drop = (owner: DocChildBlockLayout, x: number, y: number) =>
    projectChildDrop(scene, group, owner, { x, y }, { x: -18, y: 10 });

  it('projects an entire subtree and excludes its descendants from the hit test', () => {
    expect(drop(parent, 12, 66)).toBeUndefined();
    expect(drop(parent, -18, 103)).toMatchObject({ parent: [1], boundary: 2, gap: { height: 48 } });
  });
  it('resolves depth from horizontal motion without changing the source tree', () => {
    expect(drop(last, -18, 94)).toBeUndefined();
    expect(drop(last, 12, 94)).toMatchObject({ parent: [1, 0, 1], level: 2, boundary: 1, gap: { x: 30 } });
    expect(drop(nested, -18, 66)).toMatchObject({ parent: [1], level: 1, boundary: 1, gap: { x: 0 } });
    expect(drop(last, -46, 94)).toMatchObject({ parent: [], level: 0, boundary: 2 });
    expect(drop(last, 25, 129)).toMatchObject({ parent: [], level: 0, boundary: 2, gap: { y: 120 } });
  });
});
