import { type RenderContext } from '@searsuite/sear-render-context';
import { PositionRect } from '@searsuite/sear-foundation-rect';
import { RichTextSelectionNode } from '../src/RichTextSelectionNode';
import { getSelectionGridLineGaps } from '../src/SelectionGridLineGaps';

it('keeps grid lines and merged-cell edges clear while preserving the selection fill', () => {
  const context = {
    save: jest.fn(), restore: jest.fn(), beginPath: jest.fn(), rect: jest.fn(),
    setFillStyle: jest.fn(), fill: jest.fn(),
  };
  const block = { x: 0, y: 0, width: 40, height: 20 };
  const fillColor = 'rgba(56, 110, 246, 0.22)';
  const cells = [
    { x: 0, y: 0, width: 20, height: 10, edges: {} },
    { x: 20, y: 0, width: 20, height: 10, edges: { left: false } },
    { x: 0, y: 10, width: 40, height: 10, edges: { top: false } },
  ];
  const gaps = cells.flatMap((cell) => getSelectionGridLineGaps(cell, block, 1, cell.edges));
  const node = new RichTextSelectionNode({
    nodeKey: 'selection', rect: block,
    rects: [{ ...block, fillColor, preserveGridLines: true }],
  });
  node.drawScene(context as unknown as RenderContext, undefined, gaps);
  const coverage = (x: number, y: number) => context.rect.mock.calls.filter(([left, top, width, height]) =>
    x >= left && x < left + width && y >= top && y < top + height).length;

  expect(context.setFillStyle).toHaveBeenCalledWith(fillColor);
  expect(context.fill).toHaveBeenCalledTimes(1);
  expect(coverage(10, 5)).toBe(1);
  expect(coverage(19, 5)).toBe(0);
  expect(coverage(20, 5)).toBe(1);
  expect(coverage(20, 9)).toBe(0);
  expect(coverage(20, 10)).toBe(1);
  expect(coverage(20, 15)).toBe(1);
  expect(coverage(0, 0)).toBe(0);
  expect(node.getSelectionRects()).toEqual([{ ...block, fillColor, preserveGridLines: true }]);
});

it('keeps ordinary text selection rectangles intact', () => {
  const context = {
    save: jest.fn(), restore: jest.fn(), beginPath: jest.fn(), rect: jest.fn(),
    setFillStyle: jest.fn(), fill: jest.fn(),
  };
  const rect = { x: 4, y: 6, width: 12, height: 10 };
  new RichTextSelectionNode({ nodeKey: 'text', rect, rects: [rect] }).drawScene(
    context as unknown as RenderContext, undefined, [{ x: 8, y: 6, width: 2, height: 10 }],
  );
  expect(context.rect.mock.calls).toEqual([[4, 6, 12, 10]]);
});

it('lightens the original grid gaps only within structurally selected blocks', () => {
  const context = {
    save: jest.fn(), restore: jest.fn(), beginPath: jest.fn(), rect: jest.fn(), clip: jest.fn(),
    setFillStyle: jest.fn(), fill: jest.fn(),
  };
  const block = { x: 0, y: 0, width: 40, height: 20 };
  const text = { x: 4, y: 25, width: 12, height: 10 };
  const gap = { x: 19, y: 0, width: 1, height: 20 };
  const node = new RichTextSelectionNode({
    nodeKey: 'selection', rect: { ...block, height: 35 },
    rects: [{ ...block, preserveGridLines: true }, text],
  });
  node.drawGridLineHighlight(context as unknown as RenderContext, new PositionRect(0, 0, 40, 20), [gap]);
  expect(context.rect.mock.calls).toEqual([[0, 0, 40, 20], [0, 0, 40, 20], [19, 0, 1, 20]]);
  expect(context.clip).toHaveBeenCalledTimes(2);
  expect(context.setFillStyle).toHaveBeenCalledWith('rgba(255, 255, 255, 0.45)');
  expect(context.fill).toHaveBeenCalledTimes(1);
});
