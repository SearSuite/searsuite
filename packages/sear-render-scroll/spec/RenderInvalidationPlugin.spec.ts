import { NodePlatform } from '@searsuite/sear-node-adapters';
import { RenderInvalidationPlugin } from '../src';

function fixture() {
  const platform = new NodePlatform();
  const frames: Array<(time: number) => void> = [];
  jest.spyOn(platform, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame));
  const cancel = jest.spyOn(platform, 'cancelAnimationFrame').mockImplementation(() => {});
  const warn = jest.spyOn(platform, 'warn').mockImplementation(() => {});
  const plugin = new RenderInvalidationPlugin(platform);
  plugin.initialize();
  return { plugin, frames, cancel, warn };
}

test('one host frame paints all requested owners in priority order, isolating reentrant work', () => {
  const { plugin, frames } = fixture();
  const painted: string[] = [];
  const grid = plugin.register({ key: 'grid', priority: 5, render: () => {
    painted.push('grid');
    focus.request();
  } });
  const labels = plugin.register({ key: 'labels', priority: 1, render: () => painted.push('labels') });
  const focus = plugin.register({ key: 'focus', priority: 0, render: () => painted.push('focus') });
  labels.request();
  grid.request();
  grid.request();
  expect(frames).toHaveLength(1);
  frames[0]!(0);
  expect(painted).toEqual(['grid', 'labels']);
  expect(frames).toHaveLength(2);
  expect(focus.pending).toBe(true);
  frames[1]!(1);
  expect(painted).toEqual(['grid', 'labels', 'focus']);
  expect(focus.pending).toBe(false);
  plugin.dispose();
});

test('synchronous refresh consumes only its pending owner and teardown cancels stale callbacks', () => {
  const { plugin, frames, cancel } = fixture();
  const paint = jest.fn();
  const stale = jest.fn();
  const first = plugin.register({ key: 'first', priority: 1, render: paint });
  const second = plugin.register({ key: 'second', priority: 1, render: stale });
  expect(first.flush()).toBe(false);
  first.request();
  second.request();
  expect(first.flush()).toBe(true);
  expect(first.flush()).toBe(false);
  first.renderNow();
  expect(paint).toHaveBeenCalledTimes(2);
  expect(cancel).not.toHaveBeenCalled();
  second.cancel();
  expect(cancel).toHaveBeenCalledTimes(1);
  first.request();
  plugin.dispose();
  first.dispose();
  first.request();
  first.renderNow();
  frames.forEach((frame) => frame(0));
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(stale).not.toHaveBeenCalled();
  expect(paint).toHaveBeenCalledTimes(2);
});

test('superseded owners lose pending work, and a failed paint cannot starve another owner', () => {
  const { plugin, frames, warn } = fixture();
  const paint = jest.fn();
  const first = plugin.register({ key: 'original', priority: 0, render: paint });
  first.request();
  const replacement = plugin.register({ key: 'original', priority: 0, render: jest.fn() });
  expect(first.pending).toBe(false);
  first.request();
  expect(first.pending).toBe(false);
  replacement.dispose();
  const next = plugin.register({ key: 'second', priority: 1, render: () => { throw new Error('failed'); } });
  first.request();
  next.request();
  frames[1]!(1);
  expect(paint).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledTimes(1);
  plugin.dispose();
});
