import { PluginManager } from '@searsuite/sear-assembly-plugin';
import { BoardNodeType } from '@searsuite/sear-domain-board';
import { BoardTransactionOT, createUpdateBoardNodeOTOperation } from '@searsuite/sear-domain-ot';
import { createTransaction } from '@searsuite/sear-domain-transaction';
import { BoardNodesPlugin } from '../src';

describe('BoardNodesPlugin transaction OT contribution', () => {
  it('uses the common PluginManager to resolve, invert and transform owner transactions', () => {
    const node = {
      id: 'node',
      type: BoardNodeType.Doc,
      resourceId: 'doc',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      zIndex: 0,
    };
    const owner = new BoardNodesPlugin({ nodes: [node] });
    const manager = new PluginManager();
    manager.registerPlugin(owner);
    expect(manager.getCollaborativeTransactionPlugin('board.nodes')).toBe(owner);
    const { contribution } = manager.getDocumentStateContributions()[0]!;
    expect(contribution.key).toBe('board.nodes');
    const captured = contribution.capture(owner.getState())!;
    const encoded = contribution.codec.serialize(captured);
    const restored = contribution.codec.deserialize(JSON.parse(JSON.stringify(encoded)), 'board.nodes');
    expect(restored).toEqual(captured);
    expect(restored).not.toBe(captured);
    expect(() => contribution.codec.deserialize({ nodes: [node, node] }, 'board.nodes')).toThrow();

    const local = createTransaction(owner.key, [createUpdateBoardNodeOTOperation(node, { x: 20 })]);
    const other = createTransaction(owner.key, [createUpdateBoardNodeOTOperation(node, { height: 200 })]);
    expect(manager.getTransactionOTContribution(local)?.definition).toBe(BoardTransactionOT);
    const rebased = manager.transformTransaction(local, other)!;
    const resized = { ...node, height: 200 };
    expect(rebased.operations).toEqual([createUpdateBoardNodeOTOperation(resized, { x: 20 })]);
    expect(manager.invertTransaction(rebased)?.operations).toEqual([
      createUpdateBoardNodeOTOperation({ ...resized, x: 20 }, { x: 0 }),
    ]);
    manager.clearPlugins();
    expect(manager.getCollaborativeTransactionPlugin('board.nodes')).toBeUndefined();
    expect(manager.getDocumentStateContributions()).toEqual([]);
    expect(manager.getTransactionOTContribution(local)).toBeUndefined();
  });
});
