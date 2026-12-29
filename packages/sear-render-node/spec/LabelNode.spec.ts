import { PositionRect } from '@searsuite/sear-foundation-rect';
import { HeadlessRenderContext } from '@searsuite/sear-render-context';
import { FixBoxNode, IconNode, LabelNode, type NodeProperties } from '../src';

const rect = { x: 2, y: 10, width: 4, height: 20 };

test('labels fit whole graphemes, including combined accents and emoji, and omit an unfittable ellipsis', () => {
  const context = new HeadlessRenderContext();
  const text = jest.spyOn(context, 'fillText');
  const label = (value: string, width: number) =>
    new LabelNode({ ...rect, width }, { text: value, baseline: 14, font: '12px sans-serif' });
  label('A👩‍💻XYZ', 4).drawScene(context);
  label('a\u0301xyz', 3).drawScene(context);
  label('xy', 2).drawScene(context);
  label('long', 0.5).drawScene(context);
  expect(text.mock.calls).toEqual([['A…', 2, 24], ['a\u0301…', 2, 24], ['xy', 2, 24]]);
});

test('box, label and icon nodes share rectangular and polygonal clipping', () => {
  const context = new HeadlessRenderContext();
  const clip = jest.spyOn(context, 'clip');
  const move = jest.spyOn(context, 'moveTo');
  const line = jest.spyOn(context, 'lineTo');
  const nodes = [
    new FixBoxNode<NodeProperties>(rect, { strokeInside: true, fill: '#fff' }),
    new LabelNode(rect, { text: 'A', baseline: 2, font: '12px sans-serif' }),
    new IconNode(rect, { paths: [[[0, 0], [3, 2]]], stroke: '#123' }),
  ];
  for (const node of nodes) {
    node.drawScene(context, new PositionRect(1, 1, 12, 15));
    node.drawScene(context, [[1, 1], [5, 1], [4, 9]]);
  }
  expect(clip).toHaveBeenCalledTimes(6);
  expect(move).toHaveBeenCalledWith(2, 10);
  expect(line).toHaveBeenCalledWith(5, 12);
});

test('a failed glyph draw restores the rendering state', () => {
  const context = new HeadlessRenderContext();
  const restore = jest.spyOn(context, 'restore');
  jest.spyOn(context, 'fillText').mockImplementation(() => { throw new Error('paint failure'); });
  const label = new LabelNode(rect, { text: 'abc', baseline: 12, font: '10px serif' });
  expect(() => label.drawScene(context)).toThrow('paint failure');
  expect(restore).toHaveBeenCalledTimes(1);
});
