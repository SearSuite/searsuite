import { BoardNodeCollection, BoardNodeType, type BoardNode } from '@searsuite/sear-domain-board';
import {
  BaseOT,
  BoardOT,
  BoardOTActionName,
  BoardOTChangeType,
  BoardTransactionOT,
  createAddBoardNodeOTOperation,
  createBoardNodeOTOperation,
  createBuiltinTransactionOTRegistry,
  createRemoveBoardNodeOTOperation,
  createUpdateBoardNodeOTOperation,
  OTTransformPriority,
  type BoardOTOperation,
} from '../src';

const node: BoardNode = {
  id: 'a',
  type: BoardNodeType.Doc,
  resourceId: 'doc-1',
  x: -50,
  y: 20,
  width: 200,
  height: 100,
  zIndex: 0,
};
const sheet = { ...node, id: 'b', type: BoardNodeType.Sheet, resourceId: 'sheet-1' };
const update = createUpdateBoardNodeOTOperation;
const add = createAddBoardNodeOTOperation;
const remove = createRemoveBoardNodeOTOperation;

function apply(nodes: readonly BoardNode[], operations: BoardOTOperation[]): BoardNode[] {
  return BoardOT.apply(new BoardNodeCollection({ nodes }), operations).list();
}

function converge(
  nodes: BoardNode[],
  left: BoardOTOperation[],
  right: BoardOTOperation[],
  priority: OTTransformPriority,
): BoardNode[] {
  const registry = createBuiltinTransactionOTRegistry();
  const pair = registry.transformPair(BoardTransactionOT, left, BoardTransactionOT, right, priority);
  const leftFirst = apply(nodes, left);
  const rightFirst = apply(nodes, right);
  const result = apply(leftFirst, pair.right);
  expect(apply(rightFirst, pair.left)).toEqual(result);
  expect(apply(result, registry.invert(BoardTransactionOT, pair.left))).toEqual(rightFirst);
  expect(apply(result, registry.invert(BoardTransactionOT, pair.right))).toEqual(leftFirst);
  return result;
}

describe('BoardOT', () => {
  it('extends the common OT base and applies/inverts detached placement changes', () => {
    expect(new BoardOT()).toBeInstanceOf(BaseOT);
    const moved = { ...node, x: -90, width: 300 };
    const operations = [add(node), update(node, { x: -90, width: 300 }), add(sheet), remove(moved)];
    expect(apply([], operations)).toEqual([sheet]);
    expect(apply([sheet], BoardOT.invert(operations))).toEqual([]);
    expect(BoardOT.compose(operations.slice(0, 2), operations.slice(2))).toEqual([add(sheet)]);
    const destination = [add(node)];
    BoardOT.append(destination, update(node, { x: -90, width: 300 }));
    expect(destination).toEqual([add(moved)]);
  });

  it('commutes distinct nodes and merges disjoint geometry edits to one placement', () => {
    const left = [update(node, { x: 42, zIndex: 3 }), add(sheet)];
    const right = [update(node, { width: 450, y: -70 })];
    const expected = [{ ...node, x: 42, zIndex: 3, width: 450, y: -70 }, sheet];
    for (const priority of Object.values(OTTransformPriority))
      expect(converge([node], left, right, priority)).toEqual(expected);
  });

  it('resolves overlapping fields by priority while retaining nonconflicting changes', () => {
    const left = [update(node, { x: 10, height: 300 })];
    const right = [update(node, { x: 20, width: 500 })];
    expect(converge([node], left, right, OTTransformPriority.LEFT)).toEqual([
      { ...node, x: 10, height: 300, width: 500 },
    ]);
    expect(converge([node], left, right, OTTransformPriority.RIGHT)).toEqual([
      { ...node, x: 20, height: 300, width: 500 },
    ]);
  });

  it('rebases multi-operation sequences and makes removal win over geometry edits', () => {
    const moved = { ...node, x: 80 };
    const left = [update(node, { x: 80 }), update(moved, { height: 250 }), add(sheet)];
    const right = [update(node, { y: 90 }), remove({ ...node, y: 90 })];
    for (const priority of Object.values(OTTransformPriority)) {
      expect(converge([node], left, right, priority)).toEqual([sheet]);
      expect(converge([node], [remove(node)], [remove(node)], priority)).toEqual([]);
    }
  });

  it('resolves duplicate additions and resource replacement atomically', () => {
    const other = { ...node, resourceId: 'doc-2', width: 300 };
    expect(converge([], [add(node)], [add(other)], OTTransformPriority.LEFT)).toEqual([node]);
    expect(converge([], [add(node)], [add(other)], OTTransformPriority.RIGHT)).toEqual([other]);
    expect(converge([node], [remove(node), add(other)], [update(node, { x: 60 })], OTTransformPriority.RIGHT)).toEqual([
      other,
    ]);
    expect(converge([node], [remove(node), add(other)], [remove(node)], OTTransformPriority.LEFT)).toEqual([]);
  });

  it('retains placement intent across rebasing over a third competing addition', () => {
    const first = { ...node, x: 10 };
    const second = { ...node, width: 500 };
    const prior = [add(node)];
    const left = BoardOT.transform([add(first)], prior, OTTransformPriority.LEFT);
    const right = BoardOT.transform([add(second)], prior, OTTransformPriority.LEFT);
    expect(left[0]?.bn.kind).toBe(BoardOTChangeType.Placement);
    expect(right[0]?.bn.kind).toBe(BoardOTChangeType.Placement);
    expect(converge([node], left, right, OTTransformPriority.LEFT)).toEqual([first]);
    expect(converge([node], left, right, OTTransformPriority.RIGHT)).toEqual([second]);
  });

  it('round trips its registered versioned codec and rejects malformed operations', () => {
    const registry = createBuiltinTransactionOTRegistry();
    const operations = [add(node), update(node, { x: 0 })];
    const encoded = registry.encode(BoardTransactionOT, operations);
    const decoded = registry.decode('sear.board', 1, encoded);
    expect(decoded).toEqual(operations);
    expect(decoded[0]).not.toBe(operations[0]);
    const kind = BoardOTChangeType.Placement;
    for (const malformed of [
      null,
      {},
      { p: [1], bn: { kind, value: node, prev: null } },
      { p: ['b'], bn: { kind, value: node, prev: null } },
      { p: ['a'], bn: { kind, value: { ...node, width: -1 }, prev: null } },
      { p: ['a'], bn: { kind, value: node } },
      { p: ['a'], bn: { value: node, prev: null } },
      { p: ['a'], bn: { kind: BoardOTChangeType.Geometry, value: node, prev: null } },
      { p: ['a'], bn: { kind, value: null, prev: null } },
    ])
      expect(() => registry.decode('sear.board', 1, [malformed])).toThrow(/Invalid payload/);
    expect(() => createBoardNodeOTOperation('a', { ...node, x: Infinity }, null)).toThrow(/Invalid/);
  });

  it('rejects stale or inconsistent chains without partially applying a valid change', () => {
    const snapshot = new BoardNodeCollection({ nodes: [node, sheet] });
    expect(() => BoardOT.apply(snapshot, [update(node, { x: 0 }), update({ ...sheet, x: 999 }, { y: 50 })])).toThrow(
      /previous node/,
    );
    expect(snapshot.list()).toEqual([node, sheet]);
    expect(() => BoardOT.compose([update(node, { x: 0 })], [update(node, { y: 0 })])).toThrow(/previous node/);
    expect(() =>
      BoardOT.transform([update(node, { x: 0 })], [update({ ...node, x: 99 }, { y: 0 })], OTTransformPriority.LEFT),
    ).toThrow(/previous node/);
    expect(() => BoardOT.apply(snapshot, [add(node), remove(node)])).toThrow(/Duplicate/);
    expect(() => BoardOT.apply(snapshot, [remove({ ...sheet, id: 'missing' })])).toThrow(/Unknown/);
  });

  it('handles identical changes and finite geometry boundaries', () => {
    expect(converge([node], [update(node, { x: 4 })], [update(node, { x: 4 })], OTTransformPriority.LEFT)).toEqual([
      { ...node, x: 4 },
    ]);
    expect(converge([node], [update(node, {})], [update(node, { x: 4 })], OTTransformPriority.RIGHT)).toEqual([
      { ...node, x: 4 },
    ]);
    const base = { ...node, x: 0, width: 1 };
    const position = { ...base, x: Number.MAX_VALUE };
    const size = { ...base, width: Number.MAX_VALUE };
    expect(converge([base], [update(base, position)], [update(base, size)], OTTransformPriority.LEFT)).toEqual([
      position,
    ]);
    expect(converge([base], [update(base, position)], [update(base, size)], OTTransformPriority.RIGHT)).toEqual([size]);
    expect(add(node)[BoardOTActionName.Node].value).not.toBe(node);
  });
});
