import { appendRoundedRectPath, HeadlessRenderContext, paintRoundedRectShadow } from '../src';

describe('Rounded rectangle drawing', () => {
  it('clamps large radii to the rectangle and leaves its corner outside the contour', () => {
    const context = new HeadlessRenderContext();
    const moves = jest.spyOn(context, 'moveTo');
    const lines = jest.spyOn(context, 'lineTo');
    const close = jest.spyOn(context, 'closePath');
    appendRoundedRectPath(context, { x: 10, y: 20, width: 20, height: 10 }, 50);
    expect(moves).toHaveBeenCalledWith(25, 20);
    expect(lines).toHaveBeenCalledTimes(20);
    expect(lines.mock.calls.every(([x, y]) => x >= 10 && x <= 30 && y >= 20 && y <= 30)).toBe(true);
    expect(lines.mock.calls).not.toContainEqual([10, 20]);
    expect(close).toHaveBeenCalledTimes(1);

    const rect = jest.spyOn(context, 'rect');
    appendRoundedRectPath(context, { x: 10, y: 20, width: 20, height: 10 }, 0);
    expect(rect).toHaveBeenCalledWith(10, 20, 20, 10);
  });

  it('draws a bounded sequence of translucent shadow layers in preserved render state', () => {
    const context = new HeadlessRenderContext();
    context.setViewScale(2);
    const fill = jest.spyOn(context, 'fill');
    const style = jest.spyOn(context, 'setFillStyle');
    const save = jest.spyOn(context, 'save');
    const restore = jest.spyOn(context, 'restore');
    const shadow = { radius: 4, blurRadius: 4, offsetX: 0, offsetY: 1, color: [30, 38, 52] as const, opacity: 0.18 };
    paintRoundedRectShadow(context, { x: 10, y: 20, width: 80, height: 60 }, shadow);
    expect(fill).toHaveBeenCalledTimes(8);
    expect(style.mock.calls[0]![0]).toMatch(/^rgba\(30,38,52,0\.005/);
    expect(save).toHaveBeenCalledTimes(1);
    expect(restore).toHaveBeenCalledTimes(1);
    fill.mockClear();
    paintRoundedRectShadow(context, { x: 10, y: 20, width: 80, height: 60 }, { ...shadow, opacity: 0 });
    expect(fill).not.toHaveBeenCalled();
  });
});
