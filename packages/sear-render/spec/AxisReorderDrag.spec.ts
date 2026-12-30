import { mountPointerPlugins } from './mountPointerPlugins';
import { CursorToken } from '@searsuite/sear-render-cursor';
import { type Platform } from '@searsuite/sear-foundation-platform';
import { type PointerCapture, type PointerCaptureHandlers } from '@searsuite/sear-render-input';
import { SheetDragAxis } from '@searsuite/sear-plugin-selection';
import { AxisReorderDrag, AxisReorderDragAction, type AxisReorderDragHost, type AxisReorderDragInput } from '../src/sheet/selection/AxisReorderDrag';

const point = (coordinate: number) => ({ view: { x: coordinate, y: coordinate } });

function fixture() {
  const frames: ((time: number) => void)[] = [];
  const platform = {
    requestAnimationFrame: jest.fn((callback) => { frames.push(callback); return frames.length; }),
    cancelAnimationFrame: jest.fn(), warn: jest.fn(),
  } as unknown as jest.Mocked<Platform>;
  let handlers: PointerCaptureHandlers | undefined;
  const stop = jest.fn(() => { handlers = undefined; });
  const pointer = { supportsCapture: true, start: jest.fn((next) => { handlers = next; return stop; }), stop } as unknown as PointerCapture;
  let offset = 0;
  let valid = true;
  const boundaries = [0, 40, 64, 88, 120];
  const geometry = { count: boundaries.length - 1, boundary: (index: number) => boundaries[index],
    indexAt: (coordinate: number) => boundaries.findIndex((boundary) => coordinate < boundary) - 1 };
  const host: jest.Mocked<AxisReorderDragHost<string>> = {
    owner: 'test.axis',
    drag: mountPointerPlugins({ capture: pointer, platform }).drag,
    cursor: { token: CursorToken.Grabbing, priority: 300 },
    project: jest.fn((_context, _axis, event) => valid ? {
      geometry, coordinate: event.view.x + offset, viewportCoordinate: event.view.x, viewportStart: 0, viewportEnd: 90,
    } : undefined),
    scrollBy: jest.fn((_context, _axis, delta) => { offset += delta; }),
    invalidate: jest.fn(), commit: jest.fn(), onError: jest.fn(),
    dispatch: jest.fn((input: AxisReorderDragInput) => { drag.apply(input); }),
  };
  const drag = new AxisReorderDrag(host);
  return { drag, host, frames, platform, stop, handlers: () => handlers!, invalidateSource: () => { valid = false; } };
}

describe('AxisReorderDrag', () => {
  it.each([SheetDragAxis.Row, SheetDragAxis.Column])('uses the destination at release for axis %s and only commits once', (axis) => {
    const f = fixture();
    const source = { start: [0, 0] as [number, number], end: [0, 0] as [number, number] };
    source.end[1 - axis] = 3;
    f.drag.start('table', axis, source, point(10));
    f.handlers().onMove!(point(73));
    expect(f.drag.preview?.destination.before).toBe(2);
    expect(f.host.commit).not.toHaveBeenCalled();
    f.handlers().onRelease!(point(110));
    expect(f.host.commit).toHaveBeenCalledWith('table', { source, axis, before: 4 });
    expect(f.host.drag.owner).toBeUndefined();
    expect(f.stop).toHaveBeenCalledTimes(1);
    expect(f.platform.cancelAnimationFrame).toHaveBeenCalledWith(1);
    expect(f.drag.preview).toBeUndefined();
    f.drag.apply({ action: AxisReorderDragAction.Release, point: point(120) });
    expect(f.host.commit).toHaveBeenCalledTimes(1);
  });

  it('owns the captured pointer sample between commands', () => {
    const f = fixture();
    const start = point(45);
    f.drag.start('table', SheetDragAxis.Column, { start: [0, 0], end: [3, 0] }, start);
    start.view.x = 89;
    f.frames[0](0);
    expect(f.host.scrollBy).not.toHaveBeenCalled();
    const update = point(45);
    f.handlers().onMove!(update);
    update.view.x = 89;
    f.frames[1](16);
    expect(f.host.scrollBy).not.toHaveBeenCalled();
  });

  it('keeps advancing the insertion boundary as the host scrolls and cancels without writes', () => {
    const f = fixture();
    f.drag.start('table', SheetDragAxis.Column, { start: [0, 0], end: [3, 0] }, point(12));
    f.handlers().onMove!(point(77));
    expect(f.drag.preview?.destination.before).toBe(3);
    f.frames[0](0);
    f.frames[1](16);
    f.frames[2](32);
    expect(f.host.scrollBy).toHaveBeenCalledTimes(3);
    expect(f.drag.preview?.destination.before).toBe(4);
    f.handlers().onCancel!();
    f.frames[3](48);
    expect(f.host.scrollBy).toHaveBeenCalledTimes(3);
    expect(f.host.commit).not.toHaveBeenCalled();
    expect(f.drag.preview).toBeUndefined();
  });

  it('ignores no-op drops and cancels when the immutable host source is no longer available', () => {
    const f = fixture();
    const source = { start: [0, 0] as [number, number], end: [1, 3] as [number, number] };
    f.drag.start('table', SheetDragAxis.Row, source, point(10));
    f.handlers().onRelease!(point(55));
    expect(f.host.commit).not.toHaveBeenCalled();
    f.drag.start('table', SheetDragAxis.Row, source, point(10));
    f.invalidateSource();
    f.handlers().onRelease!(point(120));
    expect(f.host.commit).not.toHaveBeenCalled();
    expect(f.drag.preview).toBeUndefined();
  });

  it('releases an unmounted gesture without redrawing or processing a late input', () => {
    const f = fixture();
    const source = { start: [0, 0] as [number, number], end: [0, 3] as [number, number] };
    f.drag.start('table', SheetDragAxis.Row, source, point(10));
    const captured = f.handlers();
    f.host.invalidate.mockClear();
    f.drag.destroy();
    f.frames[0](0);
    captured.onRelease!(point(120));
    f.drag.start('table', SheetDragAxis.Row, source, point(10));
    expect(f.host.invalidate).not.toHaveBeenCalled();
    expect(f.host.commit).not.toHaveBeenCalled();
    expect(f.drag.preview).toBeUndefined();
    expect(f.stop).toHaveBeenCalledTimes(1);
  });

  it('cleans up before reporting a rejected move', async () => {
    const f = fixture();
    const error = new Error('Cannot split a merged cell');
    f.host.commit.mockRejectedValueOnce(error);
    f.drag.start('table', SheetDragAxis.Row, { start: [0, 0], end: [0, 3] }, point(10));
    f.handlers().onRelease!(point(120));
    expect(f.drag.preview).toBeUndefined();
    await Promise.resolve();
    expect(f.host.onError).toHaveBeenCalledWith(error);
    expect(f.stop).toHaveBeenCalledTimes(1);
  });
});
