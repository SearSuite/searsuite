import { PositionRect } from '@searsuite/sear-foundation-rect';
import type { RenderContext } from '@searsuite/sear-render-context';
import { CellVisualLayerNode } from '../src/CellVisualLayerNode';
import type { Node as RenderTreeNode } from '../src/Node';
import type { NodeProperties } from '../src/types';

it('BUG-1385 clips visual layers to the dirty strip before drawing over retained text', () => {
  const node: RenderTreeNode<NodeProperties> = new CellVisualLayerNode(
    { x: 50, y: 24, width: 100, height: 24 }, {},
    { slot: 'bar', x: 0, y: 0, width: 1, height: 1, fill: '#4280c7' },
  );
  const context = { save: jest.fn(), restore: jest.fn(), rect: jest.fn(), clip: jest.fn(),
    beginPath: jest.fn(), setFillStyle: jest.fn(), fill: jest.fn() };
  node.drawScene(context as unknown as RenderContext, new PositionRect(49, 23, 4, 26));
  expect(context.rect.mock.calls.slice(0, 2)).toEqual([[49, 23, 4, 26], [50, 24, 100, 24]]);
  expect(context.clip).toHaveBeenCalledTimes(2);
  expect(context.restore).toHaveBeenCalledTimes(1);
});
