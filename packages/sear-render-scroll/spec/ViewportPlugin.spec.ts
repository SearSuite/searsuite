import { type Platform } from '@searsuite/sear-foundation-platform';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import { ViewportPlugin } from '../src';

function fixture(target: unknown) {
  const platform: Platform = new NodePlatform();
  const stop = jest.fn();
  const observe = jest.spyOn(platform, 'observeResize').mockReturnValue(stop);
  const plugin = new ViewportPlugin(platform);
  plugin.initialize({ target });
  const notify = (width: number, height: number) => observe.mock.calls[0]![1]({ width, height });
  return { plugin, notify, observe, stop };
}

test('shares a resize observer, ignores invalid sizes and delivers distinct changes in priority order', () => {
  const root = {};
  const { plugin, notify, observe, stop } = fixture(root);
  const dispatched: string[] = [];
  const first = plugin.register({
    key: 'first', priority: 0, resize: ({ width }) => dispatched.push('first:' + width),
  });
  const second = plugin.register({
    key: 'other', priority: 10, resize: ({ width }) => dispatched.push('other:' + width),
  });
  expect(observe).toHaveBeenCalledTimes(1);
  expect(observe).toHaveBeenCalledWith(root, expect.any(Function));
  notify(0, 80);
  notify(100, -2);
  notify(NaN, 3);
  notify(20, Infinity);
  notify(100, 80);
  notify(100, 80);
  notify(105, 80);
  expect(dispatched).toEqual(['other:100', 'first:100', 'other:105', 'first:105']);
  first();
  expect(stop).not.toHaveBeenCalled();
  second();
  expect(stop).toHaveBeenCalledTimes(1);
  plugin.dispose();
  notify(200, 100);
  expect(dispatched).toHaveLength(4);
  expect(stop).toHaveBeenCalledTimes(1);
});

test('compares a layout restored by a command with the next host measurement', () => {
  const { plugin, notify, stop } = fixture({});
  let size = { width: 200, height: 90 };
  const resize = jest.fn((next) => { size = next; });
  plugin.register({ key: 'content', priority: 0, current: () => size, resize });
  notify(200, 90);
  expect(resize).not.toHaveBeenCalled();
  notify(300, 120);
  size = { width: 100, height: 90 };
  notify(300, 120);
  expect(resize).toHaveBeenCalledTimes(2);
  plugin.dispose();
  expect(stop).toHaveBeenCalledTimes(1);
});

test('offscreen mount has no native observer and seals both registration and removal', () => {
  const { plugin, observe } = fixture(undefined);
  const entry = { key: 'embedded', priority: 0, resize: jest.fn() };
  const release = plugin.register(entry);
  expect(observe).not.toHaveBeenCalled();
  plugin.enforceRegistrationBoundary(() => { throw new Error('sealed'); });
  expect(() => plugin.register(entry)).toThrow('sealed');
  expect(release).toThrow('sealed');
  plugin.dispose();
  expect(release).not.toThrow();
  expect(() => plugin.register(entry)).toThrow(/disposed/);
});
