import { createBoardEditor, PanBoardCameraCommand, ZoomBoardCameraCommand } from '../src';
import {
  AddBoardNodeCommand,
  ReadBoardDocumentQuery,
  RemoveBoardNodeCommand,
  UpdateBoardNodeCommand,
} from '@searsuite/sear-assembly-board';
import { BoardNodeType } from '@searsuite/sear-domain-board';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import { EmbeddedEditorViewRegistry, HeadlessRenderContext } from '@searsuite/sear-render-context';

describe('Board visual composition', () => {
  it('culls, retains and disposes child views with shared committed state', () => {
    const render = jest.fn(),
      destroy = jest.fn();
    const mount = jest.fn(() => ({ render, destroy }));
    const registry = new EmbeddedEditorViewRegistry([{ type: BoardNodeType.Doc, mount }]);
    const editor = createBoardEditor({
      adapters: { platform: NodePlatform, createRenderContext: () => new HeadlessRenderContext() },
      documentState: { nodes: [] },
      viewport: { width: 400, height: 400, rasterScale: 1 },
      nodeViews: registry,
    });
    const { result: id } = editor.commands.run(AddBoardNodeCommand, {
      type: BoardNodeType.Doc,
      resourceId: 'd',
      x: -500,
      y: 0,
      width: 100,
      height: 100,
      zIndex: 0,
    });
    expect(mount).not.toHaveBeenCalled();
    editor.commands.run(PanBoardCameraCommand, { x: -550, y: 0 });
    expect(mount).toHaveBeenCalledTimes(1);
    editor.commands.run(ZoomBoardCameraCommand, { zoom: 2, anchor: { x: 80, y: 80 } });
    expect(mount).toHaveBeenCalledTimes(1);
    editor.commands.run(UpdateBoardNodeCommand, { id, geometry: { x: -480 } });
    expect(mount).toHaveBeenCalledTimes(1);
    expect(editor.queries.run(ReadBoardDocumentQuery, undefined).nodes[0]?.width).toBe(100);
    editor.commands.run(RemoveBoardNodeCommand, id);
    expect(destroy).toHaveBeenCalledTimes(1);
    editor.destroy();
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('rejects cycles before invoking a resource factory', () => {
    const mount = jest.fn(() => ({ render: jest.fn(), destroy: jest.fn() }));
    const registry = new EmbeddedEditorViewRegistry([{ type: 'board', mount }]);
    const reference = { type: 'board', resourceId: 'b' };
    expect(() =>
      registry.mount({
        reference,
        ancestry: [reference],
        context: new HeadlessRenderContext(),
        viewport: { width: 100, height: 100 },
      }),
    ).toThrow(/Cyclic/);
    expect(mount).not.toHaveBeenCalled();
  });
});
