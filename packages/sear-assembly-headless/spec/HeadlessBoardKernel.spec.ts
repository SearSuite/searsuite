import { createHeadlessBoardEditor, createHeadlessDocEditor } from '../src';
import {
  AddBoardNodeCommand,
  BoardDocumentObservation,
  DocBoardNode,
  DocBoardPlugin,
  ReadBoardDocumentQuery,
  ReadBoardNodeQuery,
  ReadBoardResourceQuery,
  RemoveBoardNodeCommand,
  UpdateBoardNodeCommand,
} from '@searsuite/sear-assembly-board';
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
    editor.destroy();
  });
});
