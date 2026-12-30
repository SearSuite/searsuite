import { CommandExecutionPhase } from '@searsuite/sear-foundation-common';
import { Platform } from '@searsuite/sear-foundation-platform';
import { PresentationCommandBus } from '@searsuite/sear-assembly-commands';
import { Container, Scope } from '@searsuite/sear-foundation-di';
import { installPresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { HeadlessPointerCapture, PointerCapture, type PointerCaptureHandlers } from '@searsuite/sear-render-input';
import {
  CursorPlugin, CursorEngine, CursorToken, PointerPlugin, DragPlugin, registerPointerTarget, dragEdgeDelta, dragThresholdReached,
} from '../src';

function mount(source: 'native' | 'headless' | 'none' = 'native') {
  const container = new Container();
  const engine = { apply: jest.fn(), mount: jest.fn(), unmount: jest.fn() };
  const capture = { supportsCapture: true, start: jest.fn((_handlers: PointerCaptureHandlers) => jest.fn()), stop: jest.fn() };
  const frames: Array<(time: number) => void> = [];
  const platform = {
    requestAnimationFrame: (callback: (time: number) => void) => frames.push(callback),
    cancelAnimationFrame: jest.fn(), warn: jest.fn(),
  };
  container.registerInstance(Platform.symbol, platform);
  container.register(PresentationCommandBus.symbol, PresentationCommandBus, Scope.Singleton);
  container.registerInstance(CursorEngine.symbol, engine);
  if (source === 'native') container.registerInstance(PointerCapture.symbol, capture);
  if (source === 'headless') container.register(PointerCapture.symbol, HeadlessPointerCapture, Scope.Singleton);
  const pointer = installPresentationPlugin(container, PointerPlugin, undefined);
  const cursor = installPresentationPlugin(container, CursorPlugin, { target: {} });
  const drag = installPresentationPlugin(container, DragPlugin, undefined);
  return { container, engine, capture, pointer, cursor, drag, platform, frames };
}

const point = { x: 40, y: 30 };

test('interaction uses semantic hits while independent decorations and claims only affect output', () => {
  const { container, engine, pointer, cursor } = mount();
  let edge = 50;
  const hit = jest.fn(({ x }) => x < edge ? 0 : undefined);
  const release = registerPointerTarget(pointer, cursor, {
    key: 'row', priority: 10, hit, token: CursorToken.RowSelect,
  });
  const decorate = cursor.register({ key: 'busy', priority: 200, token: CursorToken.Copy, test: () => true });
  pointer.update(point);
  expect(pointer.current).toEqual({ key: 'row', value: 0 });
  expect(hit).toHaveBeenCalledTimes(1);
  expect(engine.apply).toHaveBeenLastCalledWith(CursorToken.Copy);
  decorate();
  expect(engine.apply).toHaveBeenLastCalledWith(CursorToken.RowSelect);
  expect(hit).toHaveBeenCalledTimes(1);
  const transient = cursor.claim({ key: 'lock', token: CursorToken.Grab, priority: 300 });
  expect(pointer.hit(point)?.key).toBe('row');
  edge = 10;
  pointer.refresh();
  expect(pointer.current).toBeUndefined();
  transient();
  expect(engine.apply).toHaveBeenLastCalledWith(CursorToken.Default);
  release();
  container.reset();
});

test('only the winning target evaluates during an update, and release restores the previous owner', () => {
  const { container, pointer } = mount();
  const lower = jest.fn(() => 'cell');
  pointer.register({ key: 'cell', priority: 1, hit: lower });
  const dispose = pointer.register({ key: 'handle', priority: 10, hit: () => 'left' });
  const listener = jest.fn();
  pointer.subscribe(listener);
  pointer.update(point);
  expect(lower).not.toHaveBeenCalled();
  expect(listener).toHaveBeenCalledWith(point, { key: 'handle', value: 'left' });
  dispose();
  expect(pointer.current?.value).toBe('cell');
  pointer.leave();
  expect(listener).toHaveBeenLastCalledWith(undefined, undefined);
  container.reset();
  expect(pointer.position).toBeUndefined();
});

test.each(['headless', 'none'] as const)('%s hosts keep drag ownership while accepting local event delivery', (source) => {
  const { container, drag } = mount(source);
  expect(drag.supportsCapture).toBe(false);
  const onCancel = jest.fn();
  const release = drag.start({ owner: 'local', onCancel });
  expect(drag.owner).toBe('local');
  release();
  expect(drag.owner).toBeUndefined();
  expect(onCancel).not.toHaveBeenCalled();
  container.reset();
});

test('a drag replaces the previous owner and rejects stale events and stale disposers', () => {
  const { container, engine, capture, drag, pointer } = mount();
  const first = { owner: 'first', onCancel: jest.fn(), onMove: jest.fn(), onRelease: jest.fn() };
  const stale = drag.start(first);
  const next = {
    owner: 'next', onCancel: jest.fn(), onRelease: jest.fn(),
    cursor: { priority: 100, token: CursorToken.Grabbing },
  };
  drag.start(next);
  expect(first.onCancel).toHaveBeenCalledTimes(1);
  expect(capture.start.mock.results[0].value).toHaveBeenCalledTimes(1);
  stale();
  capture.start.mock.calls[0][0].onMove?.({ view: point });
  capture.start.mock.calls[0][0].onRelease({ view: point });
  expect(first.onMove).not.toHaveBeenCalled();
  expect(first.onRelease).not.toHaveBeenCalled();
  pointer.leave();
  drag.setCursor('first', CursorToken.Copy);
  expect(engine.apply).toHaveBeenLastCalledWith(CursorToken.Grabbing);
  drag.setCursor('next', CursorToken.NotAllowed);
  expect(engine.apply).toHaveBeenLastCalledWith(CursorToken.NotAllowed);
  capture.start.mock.calls[1][0].onRelease({ view: point });
  capture.start.mock.calls[1][0].onCancel?.();
  expect(next.onRelease).toHaveBeenCalledTimes(1);
  expect(next.onCancel).not.toHaveBeenCalled();
  expect(drag.owner).toBeUndefined();
  expect(engine.apply).toHaveBeenLastCalledWith(CursorToken.Default);
  container.reset();
});

test('cancellation, startup failure and disposal release both capture and cursor without committing', () => {
  const { container, engine, capture, drag } = mount();
  const input = {
    owner: 'one', onCancel: jest.fn(), onRelease: jest.fn(),
    cursor: { priority: 100, token: CursorToken.Move },
  };
  capture.start.mockImplementationOnce(() => { throw Error('capture failed'); });
  expect(() => drag.start(input)).toThrow('capture failed');
  expect(drag.owner).toBeUndefined();
  expect(input.onCancel).toHaveBeenCalledTimes(1);
  expect(engine.apply).toHaveBeenLastCalledWith(CursorToken.Default);
  drag.start(input);
  capture.start.mock.calls[1][0].onCancel?.();
  expect(input.onCancel).toHaveBeenCalledTimes(2);
  drag.start(input);
  drag.dispose();
  drag.dispose();
  expect(input.onCancel).toHaveBeenCalledTimes(3);
  expect(input.onRelease).not.toHaveBeenCalled();
  expect(capture.stop).toHaveBeenCalledTimes(1);
  expect(engine.apply).toHaveBeenLastCalledWith(CursorToken.Default);
  container.reset();
});

test('drag frames coalesce, ignore other owners and never advance an interrupted session', () => {
  const { container, drag, platform, frames } = mount();
  const frame = jest.fn();
  const input = { owner: 'sort', onFrame: frame, onCancel: jest.fn() };
  drag.start(input);
  drag.requestFrame('outside');
  expect(frames).toHaveLength(0);
  drag.requestFrame('sort');
  drag.requestFrame('sort');
  expect(frames).toHaveLength(1);
  drag.start(input);
  expect(platform.cancelAnimationFrame).toHaveBeenCalledWith(1);
  drag.requestFrame('sort');
  frames[0](0);
  expect(frame).not.toHaveBeenCalled();
  frames[1](1);
  expect(frame).toHaveBeenCalledTimes(1);
  drag.requestFrame('sort');
  drag.cancelFrame('sort');
  frames[2](2);
  expect(frame).toHaveBeenCalledTimes(1);
  container.reset();
});

test('typed commands own transient state per presentation and leave queries and no-op updates silent', () => {
  const { container, cursor, pointer, drag, platform } = mount();
  const other = mount();
  const commands = container.resolve<PresentationCommandBus>(PresentationCommandBus.symbol);
  const completed: string[] = [];
  commands.subscribe(({ id, phase }) => {
    if (phase === CommandExecutionPhase.Completed) completed.push(id);
  });
  const observer = jest.fn(() => commands.isExecuting());
  pointer.subscribe(() => { throw new Error('failed observer'); });
  pointer.subscribe(observer);
  pointer.refresh();
  pointer.leave();
  cursor.resolve(point);
  pointer.hit(point);
  other.pointer.update(point);
  expect(completed).toEqual([]);
  expect(pointer.position).toBeUndefined();
  pointer.update(point);
  expect(observer).toHaveReturnedWith(false);
  expect(platform.warn).toHaveBeenCalledTimes(1);
  pointer.refresh();
  pointer.leave();
  pointer.leave();
  const release = cursor.claim({ key: 'temporary', priority: 1, token: CursorToken.Pointer });
  release();
  release();
  const end = drag.start({ owner: 'move', onFrame: jest.fn(), onCancel: jest.fn() });
  drag.requestFrame('move');
  drag.requestFrame('move');
  drag.cancelFrame('move');
  drag.cancelFrame('move');
  end();
  end();
  expect(completed).toEqual([
    'presentation.pointer.update', 'presentation.pointer.refresh', 'presentation.pointer.update',
    'presentation.cursor.claim', 'presentation.cursor.release',
    'presentation.drag.start', 'presentation.drag.frame', 'presentation.drag.frame', 'presentation.drag.finish',
  ]);
  drag.dispose();
  cursor.dispose();
  pointer.dispose();
  expect(commands.getRegisteredCommandIds()).toEqual([]);
  expect(other.pointer.position).toEqual(point);
  container.reset();
  other.container.reset();
});

test('a failed hit or invalid session cannot overwrite a valid sample or active owner', () => {
  const { container, pointer, drag } = mount();
  pointer.register({
    key: 'cell', priority: 1,
    hit: ({ x }) => {
      if (x === 100) throw new Error('geometry unavailable');
      return 'cell';
    },
  });
  pointer.update(point);
  expect(() => pointer.update({ ...point, x: 100 })).toThrow('geometry unavailable');
  expect(pointer.position).toEqual(point);
  expect(pointer.current).toEqual({ key: 'cell', value: 'cell' });
  const cancel = jest.fn();
  const release = drag.start({ owner: 'first', onCancel: cancel });
  expect(() => drag.start({ owner: '', onCancel: jest.fn() })).toThrow(/owner/);
  expect(drag.owner).toBe('first');
  expect(cancel).not.toHaveBeenCalled();
  release();
  container.reset();
});

test('thresholds and edge bands are measured in logical view coordinates', () => {
  expect(dragThresholdReached(point, { x: 42, y: 30 }, 3)).toBe(false);
  expect(dragThresholdReached(point, { x: 42, y: 30 }, 3, 1.5)).toBe(true);
  expect(dragEdgeDelta(42, 20, 140)).toBe(-12);
  expect(dragEdgeDelta(44, 20, 140)).toBe(0);
  expect(dragEdgeDelta(125, 20, 140)).toBe(12);
});
