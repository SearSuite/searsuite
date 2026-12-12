import { type RenderContext } from '@searsuite/sear-render-context';
import { RichTextBlockNode } from '../src/RichTextBlockNode';
import { type RichTextLineRenderer } from '../src/RichTextLinePainter';

it('paints shared box edges once and preserves all four edges by default', () => {
  const context = {
    save: jest.fn(), restore: jest.fn(), setStrokeStyle: jest.fn(), setLineWidth: jest.fn(),
    beginPath: jest.fn(), moveTo: jest.fn(), lineTo: jest.fn(), stroke: jest.fn(), strokeRect: jest.fn(),
  };
  const node = new RichTextBlockNode({
    block: { id: 'table', index: 0 }, lines: [], font: '16px sans-serif',
    rect: { x: 10, y: 20, width: 100, height: 60 },
    lineRenderer: {} as RichTextLineRenderer,
    boxes: [
      { x: 0, y: 0, width: 50, height: 30, borderColor: '#aaa' },
      { x: 50, y: 0, width: 50, height: 30, borderColor: '#aaa', borderEdges: { left: false } },
      { x: 0, y: 30, width: 50, height: 30, borderColor: '#aaa', borderEdges: { top: false } },
      { x: 50, y: 30, width: 50, height: 30, borderColor: '#aaa', borderEdges: { top: false, left: false } },
    ],
  });
  node.drawScene(context as unknown as RenderContext);
  // One complete outer box and eight owned edges: no second stroke beside a shared edge.
  expect(context.strokeRect).toHaveBeenCalledTimes(1);
  expect(context.moveTo).toHaveBeenCalledTimes(8);
  expect(context.lineTo).toHaveBeenCalledTimes(8);
  const segments = context.moveTo.mock.calls.map((start, index) => [start, context.lineTo.mock.calls[index]]);
  expect(segments).not.toContainEqual([[60.5, 20.5], [60.5, 49.5]]);
  expect(segments).not.toContainEqual([[10.5, 50.5], [59.5, 50.5]]);
});
