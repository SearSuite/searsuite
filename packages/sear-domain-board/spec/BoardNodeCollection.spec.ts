import { BoardNodeCollection, BoardNodeType, type BoardNode } from '../src';

const node: BoardNode = {
  id: 'a',
  type: BoardNodeType.Doc,
  resourceId: 'document-1',
  x: -100,
  y: -50,
  width: 200,
  height: 300,
  zIndex: 0,
};

describe('BoardNodeCollection', () => {
  it('supports signed world positions and detaches snapshots', () => {
    const nodes = new BoardNodeCollection({ nodes: [node] });
    expect(nodes.get('a')).toEqual(node);
    const copy = nodes.get('a')!;
    Object.assign(copy, { x: 100 });
    expect(nodes.get('a')?.x).toBe(-100);
    nodes.lockMutations();
    expect(() => nodes.set({ ...node, x: 20 })).toThrow(/command transaction/);
  });

  it('rejects duplicates, invalid frames, and incomplete resource identities', () => {
    expect(() => new BoardNodeCollection({ nodes: [node, node] })).toThrow(/Duplicate/);
    for (const invalid of [
      { ...node, width: 0 },
      { ...node, x: Infinity },
      { ...node, resourceId: '' },
    ])
      expect(() => new BoardNodeCollection({ nodes: [invalid] })).toThrow(/Invalid/);
  });
});
