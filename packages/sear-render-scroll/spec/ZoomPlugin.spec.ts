import { NodePlatform } from '@searsuite/sear-node-adapters';
import { ZoomPlugin } from '../src';

function fixture() {
  const platform = new NodePlatform();
  const zoom = new ZoomPlugin(platform);
  zoom.initialize();
  const limits = { minScale: 0.5, maxScale: 2, step: 0.1, precision: 2 };
  let scale = 1;
  const apply = jest.fn((value: number) => { scale = value; });
  const owner = { key: 'editor', priority: 0, read: () => scale, apply, limits: () => limits };
  const release = zoom.register(owner);
  return { zoom, owner, release, limits, apply, platform };
}

test('normalizes interactive and direct scales with the current feature limits', () => {
  const { zoom, owner, limits } = fixture();
  expect(() => zoom.normalize(owner.key, NaN)).toThrow(/finite/);
  expect(() => zoom.set(Infinity)).toThrow(/finite/);
  expect(zoom.normalize(owner.key, 1.326)).toBe(1.33);
  zoom.shortcuts.onZoomOut();
  expect(owner.read()).toBe(0.9);
  limits.step = 0.25;
  zoom.shortcuts.onZoomIn();
  expect(owner.read()).toBe(1.15);
  zoom.set(10);
  expect(owner.read()).toBe(2);
  zoom.set(0);
  expect(owner.read()).toBe(0.5);
  zoom.shortcuts.onZoomReset();
  expect(owner.read()).toBe(1);
  zoom.dispose();
});

test('an active camera retains fractional precision and the pointer anchor without changing the parent', () => {
  const { zoom, owner } = fixture();
  const apply = jest.fn();
  const release = zoom.register({
    key: Symbol('camera'), priority: 20, minScale: 0.1, maxScale: 4, step: 0.2,
    read: () => 0.75, apply,
  });
  const anchor = { x: 130, y: 240 };
  zoom.set(1.143567, anchor);
  expect(apply).toHaveBeenCalledWith(1.143567, anchor);
  expect(owner.read()).toBe(1);
  release();
  zoom.stepBy(1);
  expect(owner.read()).toBe(1.1);
  zoom.dispose();
});

test('observations publish applied values only and release all listeners with the view', () => {
  const { zoom, owner, release, platform } = fixture();
  const warn = jest.spyOn(platform, 'warn').mockImplementation(() => {});
  const source = zoom.source(owner.key);
  const listener = jest.fn();
  source.subscribe(() => { throw new Error('Broken host'); });
  const unsubscribe = source.subscribe(listener);
  zoom.set(1.305);
  expect(listener).not.toHaveBeenCalled();
  zoom.publish(owner.key);
  expect(listener).toHaveBeenCalledWith(source.getSnapshot());
  expect(warn).toHaveBeenCalledTimes(1);
  unsubscribe();
  zoom.publish(owner.key);
  expect(listener).toHaveBeenCalledTimes(1);
  release();
  expect(() => zoom.normalize(owner.key, 1)).toThrow(/Unregistered/);
  zoom.dispose();
  expect(() => zoom.register(owner)).toThrow(/disposed/);
});
