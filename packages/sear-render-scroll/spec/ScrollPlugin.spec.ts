import { PlatformEventName, type Platform } from '@searsuite/sear-foundation-platform';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import { ScrollPlugin, ScrollUnit, scrollUnitSize } from '../src';

function host() {
  const target = {};
  const platform: Platform = new NodePlatform();
  const stop = jest.fn();
  const listen = jest.spyOn(platform, 'addEventListener').mockReturnValue(stop);
  const offset = jest.spyOn(platform, 'readViewOffset').mockReturnValue({ x: 10, y: 5 });
  const release = jest.fn();
  const gestures = { mount: jest.fn(() => release), pinchScale: jest.fn(() => 1.2) };
  const plugin = new ScrollPlugin(platform, gestures);
  plugin.initialize({ target });
  function wheel(event: object) {
    const preventDefault = jest.fn();
    listen.mock.calls[0][2]({ preventDefault, clientX: 21, clientY: 9, ...event });
    return preventDefault;
  }
  return { plugin, listen, stop, offset, release, gestures, target, wheel };
}

test('one listener offers horizontal movement to the child and yields unconsumed events to its parent', () => {
  const { plugin, listen, stop, offset, target, wheel } = host();
  expect(listen).not.toHaveBeenCalled();
  const parent = jest.fn(() => true);
  const child = jest.fn().mockReturnValueOnce(true).mockReturnValue(false);
  const first = plugin.register({ key: 'parent', priority: 0, onScroll: parent });
  const second = plugin.registerHorizontal('child', 100, child);
  expect(listen).toHaveBeenCalledTimes(1);
  expect(listen).toHaveBeenCalledWith(target, PlatformEventName.Wheel, expect.any(Function), { capture: true });
  expect(wheel({ deltaX: 30, deltaY: 4 })).toHaveBeenCalledTimes(1);
  expect(child).toHaveBeenCalledWith({ x: 11, y: 4 }, 30, ScrollUnit.Pixel);
  expect(parent).not.toHaveBeenCalled();
  wheel({ deltaY: 13, shiftKey: true, deltaMode: ScrollUnit.Line });
  expect(child).toHaveBeenLastCalledWith({ x: 11, y: 4 }, 13, ScrollUnit.Line);
  expect(parent).toHaveBeenCalledTimes(1);
  wheel({ deltaY: 23 });
  expect(child).toHaveBeenCalledTimes(2);
  expect(parent).toHaveBeenCalledTimes(2);
  second();
  expect(stop).not.toHaveBeenCalled();
  offset.mockClear();
  wheel({ deltaY: 20 });
  expect(offset).not.toHaveBeenCalled();
  first();
  plugin.dispose();
  expect(stop).toHaveBeenCalledTimes(1);
});

test('gesture recognition is editor-local, lazy and detached with the zoom owner', () => {
  const { plugin, gestures, wheel, release, stop, target } = host();
  const onScroll = jest.fn(() => true);
  plugin.register({ key: 'other', priority: 1, onScroll: () => false });
  expect(gestures.mount).not.toHaveBeenCalled();
  const remove = plugin.register({ key: 'zoom', priority: 0, zoom: true, contains: (p) => p.x > 0, onScroll });
  expect(gestures.mount).toHaveBeenCalledWith(target);
  expect(wheel({ defaultPrevented: true })).not.toHaveBeenCalled();
  expect(wheel({ deltaX: Infinity })).not.toHaveBeenCalled();
  expect(wheel({ clientX: 5, deltaY: 7 })).not.toHaveBeenCalled();
  expect(onScroll).not.toHaveBeenCalled();
  wheel({ ctrlKey: true, deltaY: -5 });
  expect(onScroll).toHaveBeenCalledWith(expect.objectContaining({ pinchScale: 1.2 }));
  remove();
  expect(release).toHaveBeenCalledTimes(1);
  expect(stop).not.toHaveBeenCalled();
  plugin.dispose();
  expect(stop).toHaveBeenCalledTimes(1);
  expect(() => plugin.register({ key: 'x', priority: 0, onScroll })).toThrow(/disposed/);
});

test('embedded viewports accept forwarded touch input without mounting platform listeners', () => {
  const platform = new NodePlatform();
  const listen = jest.spyOn(platform, 'addEventListener');
  const plugin = new ScrollPlugin(platform);
  plugin.initialize({ target: undefined });
  const move = jest.fn(() => true);
  plugin.registerHorizontal('grid', 50, move);
  expect(listen).not.toHaveBeenCalled();
  const input = { position: { x: 0, y: 0 }, deltaX: 5, deltaY: 1, unit: ScrollUnit.Pixel, touch: true };
  expect(plugin.dispatch(input)).toBe(true);
  expect(move).toHaveBeenCalledWith(input.position, 5, ScrollUnit.Pixel);
  plugin.dispose();
  expect(plugin.dispatch(input)).toBe(false);
  expect([ScrollUnit.Pixel, ScrollUnit.Line, ScrollUnit.Page].map((unit) => scrollUnitSize(unit, 16, 640)))
    .toEqual([1, 16, 640]);
});

test('a rejected platform listener unwinds gesture setup and permits retry', () => {
  const { plugin, listen, release } = host();
  listen.mockImplementationOnce(() => { throw new Error('no target'); });
  const entry = { key: 'zoom', priority: 10, zoom: true, onScroll: () => false };
  expect(() => plugin.register(entry)).toThrow('no target');
  expect(release).toHaveBeenCalledTimes(1);
  plugin.register(entry);
  plugin.dispose();
  expect(release).toHaveBeenCalledTimes(2);
});

test('always detaches wheel routing even if a gesture adapter fails to release', () => {
  const { plugin, release, stop } = host();
  const remove = plugin.register({ key: 'zoom', priority: 0, zoom: true, onScroll: () => true });
  release.mockImplementation(() => { throw new Error('release failed'); });
  expect(remove).toThrow('release failed');
  expect(stop).toHaveBeenCalledTimes(1);
  plugin.dispose();
  expect(release).toHaveBeenCalledTimes(1);
});
