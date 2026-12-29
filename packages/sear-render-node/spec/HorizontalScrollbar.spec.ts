import { type Platform } from '@searsuite/sear-foundation-platform';
import { type RenderContext } from '@searsuite/sear-render-context';
import { beginHorizontalScrollbarDrag, horizontalScrollbarGeometry, HorizontalScrollbarPresentation } from '../src/HorizontalScrollbar';
import { HorizontalScrollbarNode } from '../src/HorizontalScrollbarNode';

it('maps both scrollbar endpoints to the intrinsic horizontal content range', () => {
  const geometry = horizontalScrollbarGeometry(200, 800, 300);
  expect(geometry.thumbWidth).toBe(50);
  expect(geometry.thumbX).toBe(75);
  expect(geometry.toOffset(-20)).toBe(0);
  expect(geometry.toOffset(300)).toBe(600);
  expect(horizontalScrollbarGeometry(0, 0, 0).thumbWidth).toBe(0);
});

it('retains the grip position when dragging the thumb and centers a track press', () => {
  const drag = beginHorizontalScrollbarDrag(200, 800, 300, 85);
  expect(drag.offsetX).toBe(300);
  expect(drag.toOffset(160)).toBe(600);
  const track = beginHorizontalScrollbarDrag(200, 800, 0, 100);
  expect(track.offsetX).toBe(300);
});

it('reveals on hover and scroll, expands over the track, and fades after leaving or ending a drag', () => {
  jest.useFakeTimers();
  const platform = {
    now: () => Date.now(),
    setTimeout: (callback: () => void, ms: number) => Number(setTimeout(callback, ms)),
    clearTimeout: (handle: number) => clearTimeout(handle),
    requestAnimationFrame: (callback: (time: number) => void) => Number(setTimeout(() => callback(Date.now()), 16)),
    cancelAnimationFrame: (handle: number) => clearTimeout(handle),
  } as unknown as Platform;
  const invalidate = jest.fn();
  const scrollbar = new HorizontalScrollbarPresentation(platform, invalidate);
  try {
    expect(scrollbar.appearance).toEqual({ opacity: 0, expanded: false, dragging: false });
    scrollbar.setHovered(true, false);
    expect(scrollbar.appearance).toEqual({ opacity: 1, expanded: false, dragging: false });
    scrollbar.setHovered(true, true);
    expect(scrollbar.appearance.expanded).toBe(true);
    scrollbar.setHovered(false, false);
    jest.advanceTimersByTime(300);
    expect(scrollbar.appearance.opacity).toBeGreaterThan(0);
    expect(scrollbar.appearance.opacity).toBeLessThan(1);
    scrollbar.setHovered(true, false);
    expect(scrollbar.appearance.opacity).toBe(1);
    scrollbar.setDragging(true);
    scrollbar.setHovered(false, false);
    jest.advanceTimersByTime(1500);
    expect(scrollbar.appearance).toEqual({ opacity: 1, expanded: true, dragging: true });
    scrollbar.setDragging(false);
    jest.advanceTimersByTime(450);
    expect(scrollbar.appearance.opacity).toBe(0);
    scrollbar.showForScroll();
    jest.advanceTimersByTime(400);
    expect(scrollbar.appearance.opacity).toBe(1);
    scrollbar.showForScroll();
    jest.advanceTimersByTime(400);
    expect(scrollbar.appearance.opacity).toBe(1);
    jest.advanceTimersByTime(500);
    expect(scrollbar.appearance.opacity).toBe(0);
    scrollbar.showForScroll();
    scrollbar.dispose();
    const calls = invalidate.mock.calls.length;
    jest.advanceTimersByTime(2000);
    expect(invalidate).toHaveBeenCalledTimes(calls);
  } finally {
    scrollbar.dispose();
    jest.useRealTimers();
  }
});

it('paints a translucent rounded thumb and only shows a track while expanded', () => {
  const context = {
    save: jest.fn(), restore: jest.fn(), setFillStyle: jest.fn(), beginPath: jest.fn(),
    moveTo: jest.fn(), lineTo: jest.fn(), closePath: jest.fn(), fill: jest.fn(),
  };
  const render = context as unknown as RenderContext;
  new HorizontalScrollbarNode('scroll', 0, 0, 200, 800, 300, { opacity: 0, expanded: false, dragging: false }).drawScene(render);
  expect(context.fill).not.toHaveBeenCalled();
  new HorizontalScrollbarNode('scroll', 0, 0, 200, 800, 300, { opacity: 1, expanded: false, dragging: false }).drawScene(render);
  expect(context.fill).toHaveBeenCalledTimes(1);
  expect(context.moveTo).toHaveBeenCalledWith(122, 3);
  expect(context.setFillStyle).toHaveBeenLastCalledWith('rgba(0, 0, 0, 0.38)');
  new HorizontalScrollbarNode('scroll', 0, 0, 200, 800, 300, { opacity: 1, expanded: true, dragging: true }).drawScene(render);
  expect(context.fill).toHaveBeenCalledTimes(3);
  expect(context.setFillStyle).toHaveBeenLastCalledWith('rgba(0, 0, 0, 0.65)');
});
