import { ReadDocBlockInteractionQuery } from '@searsuite/sear-assembly-doc';
import { createHeadlessBoardEditor, createHeadlessDocEditor } from '../src';
import {
  AddBoardNodeCommand,
  ApplyBoardOperationsCommand,
  BoardChangesObservation,
  type BoardChangesEvent,
  BoardDocumentObservation,
  DocBoardNode,
  DocBoardPlugin,
  ReadBoardDocumentQuery,
  ReadBoardNodeQuery,
  ReadBoardResourceQuery,
  RemoveBoardNodeCommand,
  UpdateBoardNodeCommand,
  UpdateBoardNodesCommand,
} from '@searsuite/sear-assembly-board';
import {
  BoardOT,
  BoardTransactionOT,
  createBuiltinTransactionOTRegistry,
  createUpdateBoardNodeOTOperation,
  OTTransformPriority,
} from '@searsuite/sear-domain-ot';
import { TransactionOrigin } from '@searsuite/sear-domain-transaction';
import { BoardNodeType } from '@searsuite/sear-domain-board';
import { ReadDocDocumentQuery } from '@searsuite/sear-assembly-doc-kernel';

describe('Headless Board composition', () => {
  it('publishes only valid committed placements and restores a detached snapshot', () => {
    const editor = createHeadlessBoardEditor({ documentState: { nodes: [] } });
    const listener = jest.fn();
    editor.observations.subscribe(BoardDocumentObservation, listener);
    expect(listener).toHaveBeenCalledWith({ nodes: [] });
    listener.mockClear();
    const input = {
      type: BoardNodeType.Sheet,
      resourceId: 'sheet-1',
      x: -20,
      y: 10,
      width: 200,
      height: 120,
      zIndex: 0,
    };
    const { result: nodeId } = editor.commands.run(AddBoardNodeCommand, input);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(() => editor.commands.run(AddBoardNodeCommand, { ...input, id: nodeId })).toThrow(/Duplicate/);
    expect(() => editor.commands.run(UpdateBoardNodeCommand, { id: nodeId, geometry: { width: -1 } })).toThrow(
      /Invalid/,
    );
    expect(listener).toHaveBeenCalledTimes(1);
    editor.commands.run(UpdateBoardNodeCommand, { id: nodeId, geometry: { x: -40 } });
    const snapshot = editor.queries.run(ReadBoardDocumentQuery, undefined);
    expect(snapshot.nodes[0]?.x).toBe(-40);
    const resource = { rows: 20, columns: 10 };
    const read = jest.fn(() => resource);
    const restored = createHeadlessBoardEditor({ documentState: snapshot, resourceReader: { read } });
    const resolvedResource = restored.queries.run(ReadBoardResourceQuery, nodeId) as typeof resource;
    expect(read).toHaveBeenCalledWith({ type: BoardNodeType.Sheet, resourceId: 'sheet-1' });
    resolvedResource.rows = 1;
    expect(resource.rows).toBe(20);
    expect(restored.queries.run(ReadBoardNodeQuery, nodeId)?.resourceId).toBe('sheet-1');
    editor.commands.run(RemoveBoardNodeCommand, nodeId);
    expect(editor.queries.run(ReadBoardDocumentQuery, undefined).nodes).toEqual([]);
    expect(restored.queries.run(ReadBoardDocumentQuery, undefined).nodes).toHaveLength(1);
    editor.destroy();
    editor.destroy();
    restored.destroy();
  });

  it('exchanges, transforms and applies committed operations through the Headless command API', () => {
    const node = {
      id: 'doc',
      type: BoardNodeType.Doc,
      resourceId: 'doc-1',
      x: 10,
      y: 20,
      width: 300,
      height: 200,
      zIndex: 0,
    };
    const left = createHeadlessBoardEditor({ documentState: { nodes: [node] } });
    const right = createHeadlessBoardEditor({ documentState: { nodes: [node] } });
    const leftEvents: BoardChangesEvent[] = [];
    const rightEvents: BoardChangesEvent[] = [];
    left.observations.subscribe(BoardChangesObservation, (event) => leftEvents.push(event));
    right.observations.subscribe(BoardChangesObservation, (event) => rightEvents.push(event));
    left.commands.run(UpdateBoardNodeCommand, { id: node.id, geometry: { x: -50 } });
    right.commands.run(UpdateBoardNodeCommand, { id: node.id, geometry: { width: 500 } });
    expect(leftEvents[0]).toMatchObject({ revision: 1, origin: TransactionOrigin.Local });
    const registry = createBuiltinTransactionOTRegistry();
    const pair = registry.transformPair(
      BoardTransactionOT,
      leftEvents[0]!.operations,
      BoardTransactionOT,
      rightEvents[0]!.operations,
      OTTransformPriority.LEFT,
    );
    const encoded = registry.encode(BoardTransactionOT, pair.right);
    left.commands.run(ApplyBoardOperationsCommand, BoardTransactionOT.decode(encoded));
    right.commands.run(ApplyBoardOperationsCommand, pair.left);
    const expected = { nodes: [{ ...node, x: -50, width: 500 }] };
    expect(left.queries.run(ReadBoardDocumentQuery, undefined)).toEqual(expected);
    expect(right.queries.run(ReadBoardDocumentQuery, undefined)).toEqual(expected);
    expect(leftEvents[1]).toMatchObject({ revision: 2, origin: TransactionOrigin.Remote, operations: pair.right });
    const current = expected.nodes[0]!;
    const valid = createUpdateBoardNodeOTOperation(current, { y: 200 });
    const stale = createUpdateBoardNodeOTOperation(current, { x: 900 });
    expect(() => left.commands.run(ApplyBoardOperationsCommand, [valid, stale])).toThrow(/previous node/);
    expect(leftEvents).toHaveLength(2);
    expect(left.queries.run(ReadBoardDocumentQuery, undefined)).toEqual(expected);
    left.commands.run(ApplyBoardOperationsCommand, []);
    expect(leftEvents).toHaveLength(2);
    left.commands.run(ApplyBoardOperationsCommand, BoardOT.invert(pair.right));
    expect(left.queries.run(ReadBoardNodeQuery, node.id)).toEqual({ ...node, x: -50 });
    left.destroy();
    right.destroy();
  });

  it('atomically updates multiple placements through the existing Board OT owner', () => {
    const first = {
      id: 'a',
      type: BoardNodeType.Doc,
      resourceId: 'doc',
      x: 10,
      y: 20,
      width: 60,
      height: 80,
      zIndex: 0,
    };
    const second = { ...first, id: 'b', x: 100 };
    const editor = createHeadlessBoardEditor({ documentState: { nodes: [first, second] } });
    const changes = jest.fn();
    editor.observations.subscribe(BoardChangesObservation, changes);
    expect(() =>
      editor.commands.run(UpdateBoardNodesCommand, [
        { id: 'a', geometry: { x: 50 } },
        { id: 'b', geometry: { width: 0 } },
      ]),
    ).toThrow();
    expect(() =>
      editor.commands.run(UpdateBoardNodesCommand, [
        { id: 'a', geometry: { x: 50 } },
        { id: 'a', geometry: { x: 60 } },
      ]),
    ).toThrow(/Duplicate/);
    expect(editor.queries.run(ReadBoardDocumentQuery, undefined)).toEqual({ nodes: [first, second] });
    expect(changes).not.toHaveBeenCalled();
    editor.commands.run(UpdateBoardNodesCommand, [
      { id: 'a', geometry: { x: 50 } },
      { id: 'b', geometry: { x: 140 } },
    ]);
    expect(changes).toHaveBeenCalledTimes(1);
    const operations = changes.mock.calls[0]![0].operations;
    expect(operations).toHaveLength(2);
    editor.commands.run(ApplyBoardOperationsCommand, BoardOT.invert(operations));
    expect(editor.queries.run(ReadBoardDocumentQuery, undefined)).toEqual({ nodes: [first, second] });
    editor.destroy();
  });

  it('persists an optional Board block in a Headless Doc without presentation dependencies', () => {
    const node = new DocBoardNode({
      id: 'block',
      type: DocBoardNode.nodeType,
      attrs: { resourceId: 'board-1', width: 200, height: 120 },
    });
    const editor = createHeadlessDocEditor({ documentState: { document: [node] }, plugins: [DocBoardPlugin] });
    expect(editor.queries.run(ReadDocDocumentQuery, undefined).document[0]).toMatchObject({
      type: 'board',
      attrs: { resourceId: 'board-1' },
    });
    expect(editor.queries.run(ReadDocBlockInteractionQuery, 0)?.actions.map((action) => action.label)).toContain('Duplicate');
    editor.destroy();
  });
});
