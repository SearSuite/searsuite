import { PositionRect } from '@searsuite/sear-foundation-rect';
import { HeadlessRenderContext } from '@searsuite/sear-render-context';
import { DocBlockDragBackgroundNode } from '../src/doc/runtimePlugin/contentRender/DocBlockDragBackgroundNode';

describe('Doc block drag background', () => {
  it.each([1, 2])('paints a soft shadow and a rounded card around the block at %s× zoom', (zoom) => {
    const context = new HeadlessRenderContext();
    context.setViewScale(zoom);
    const fill = jest.spyOn(context, 'setFillStyle');
    const rect = jest.spyOn(context, 'rect');
    const moveTo = jest.spyOn(context, 'moveTo');
    const closePath = jest.spyOn(context, 'closePath');
    const stroke = jest.spyOn(context, 'stroke');
    const clip = jest.spyOn(context, 'clip');
    const node = new DocBlockDragBackgroundNode('drag', { x: 20, y: 30, width: 60, height: 40 }, zoom);

    node.drawScene(context, new PositionRect(5, 10, 100, 80));

    expect(node.x).toBeLessThan(20);
    expect(node.width).toBeGreaterThan(60);
    expect(rect).toHaveBeenNthCalledWith(1, 5, 10, 100, 80);
    expect(clip).toHaveBeenCalledTimes(1);
    expect(fill.mock.calls[0]?.[0]).toMatch(/^rgba\(30,38,52,/);
    expect(fill).toHaveBeenLastCalledWith('#ffffff');
    expect(moveTo).toHaveBeenLastCalledWith(80 - 4 / zoom, 30 - 4 / zoom);
    expect(closePath.mock.calls.length).toBeGreaterThan(1);
    expect(stroke).not.toHaveBeenCalled();
  });
});
