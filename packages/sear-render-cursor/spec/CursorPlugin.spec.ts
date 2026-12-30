import { PresentationCommandBus } from '@searsuite/sear-assembly-commands';
import { Container, Scope } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { installPresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { PointerPlugin, CursorPlugin, CursorEngine, CursorToken, ScopedCursorEngine } from '../src';

const point = { x: 12, y: 20 };
const { Cell, Pointer, Text, Grabbing, Grab, Default } = CursorToken;
const rule = (key: string, priority: number, token: CursorToken) => ({ key, priority, token, test: () => true });

function fixture() {
  const engine = { mount: jest.fn(), apply: jest.fn(), unmount: jest.fn() };
  const warn = jest.fn();
  const container = new Container();
  container.registerInstance(Platform.symbol, { warn });
  container.register(PresentationCommandBus.symbol, PresentationCommandBus, Scope.Singleton);
  container.registerInstance(CursorEngine.symbol, engine);
  const pointer = installPresentationPlugin(container, PointerPlugin, undefined);
  const cursor = installPresentationPlugin(container, CursorPlugin, { target: {} });
  return { engine, cursor, pointer, warn };
}

test('coordinates, dynamic geometry and priorities select a single token without redundant output', () => {
  const { cursor, pointer, engine } = fixture();
  let right = 20;
  const grid = jest.fn(() => Cell);
  cursor.register({ key: 'grid', priority: 0, resolve: grid });
  cursor.register({ key: 'header', priority: 20, token: Pointer, test: ({ x, y }) => x < right && y < 30 });
  const sample = { ...point };
  pointer.update(sample);
  sample.x = 90;
  pointer.refresh();
  expect(pointer.position).toEqual(point);
  expect(grid).not.toHaveBeenCalled();
  right = 10;
  pointer.refresh();
  pointer.leave();
  expect(pointer.position).toBeUndefined();
  expect(engine.apply.mock.calls).toEqual([[Pointer], [Cell], [Default]]);
});

test('captured gestures compete by priority, without masking the underlying hit test', () => {
  const { cursor, pointer, engine } = fixture();
  cursor.register(rule('drag', 4, Grab));
  const release = cursor.claim({ key: 'drag', priority: 20, token: Grabbing });
  pointer.update(point);
  expect(cursor.resolve(point)).toBe(Grab);
  const releaseText = cursor.claim({ key: 'edit', priority: 10, token: Text });
  pointer.leave();
  release();
  release();
  pointer.update(point);
  releaseText();
  expect(engine.apply.mock.calls).toEqual([[Grabbing], [Text], [Grab]]);
  const low = cursor.claim({ key: 'low', priority: 1, token: Text });
  expect(engine.apply).toHaveBeenCalledTimes(3);
  low();
});

test('latest matching registration wins ties and disposing an older owner never resurrects it', () => {
  const { cursor, warn } = fixture();
  const first = rule('a', 10, Grab);
  const removeFirst = cursor.register(first);
  first.token = Text;
  expect(cursor.resolve(point)).toBe(Grab);
  const removeSecond = cursor.register(rule('b', 10, Pointer));
  expect(cursor.resolve(point)).toBe(Pointer);
  const removeLast = cursor.register(rule('a', 10, Cell));
  expect(cursor.resolve(point)).toBe(Cell);
  expect(warn).toHaveBeenCalledTimes(1);
  removeFirst();
  removeLast();
  expect(cursor.resolve(point)).toBe(Pointer);
  removeSecond();
  expect(cursor.resolve(point)).toBe(Default);
});

test('invalid geometry and failed contributions do not leave stale winners', () => {
  const { cursor, pointer, engine } = fixture();
  expect(() => cursor.register(rule('bad', NaN, Pointer))).toThrow(/finite/);
  expect(() => cursor.register({ key: 'missing', priority: 1, token: Pointer } as never)).toThrow(/hit test/);
  expect(() => cursor.claim({ key: '', priority: 1, token: Pointer })).toThrow(/key/);
  expect(() => cursor.claim({ key: 'gesture', priority: 1, token: '' })).toThrow(/token/);
  cursor.register(rule('good', 1, Grab));
  expect(cursor.resolve({ ...point, x: NaN })).toBe(Default);
  pointer.update(point);
  expect(() => cursor.register({ key: 'bad', priority: 2, resolve: () => { throw Error('lookup failed'); } }))
    .toThrow('lookup failed');
  expect(cursor.resolve(point)).toBe(Grab);
  pointer.update({ ...point, y: Infinity });
  expect(engine.apply).toHaveBeenLastCalledWith(Default);
});

test('a sealed editor keeps setup rules immutable and releases registrations during teardown', () => {
  const { cursor, pointer, engine } = fixture();
  const unregister = cursor.register(rule('a', 1, Cell));
  let sealed = true;
  cursor.enforceRegistrationBoundary(() => { if (sealed) throw Error('sealed'); });
  expect(() => cursor.enforceRegistrationBoundary(() => {})).toThrow();
  expect(() => cursor.register(rule('a', 5, Grab))).toThrow('sealed');
  expect(unregister).toThrow('sealed');
  pointer.update(point);
  const end = cursor.claim({ key: 'drag', priority: 3, token: Grabbing });
  end();
  expect(engine.apply).toHaveBeenLastCalledWith(Cell);
  sealed = false;
  unregister();
  cursor.dispose();
  cursor.dispose();
  pointer.update(point);
  expect(engine.unmount).toHaveBeenCalledTimes(1);
  expect(() => cursor.register(rule('a', 1, Cell))).toThrow(/disposed/);
});

test('one editor owns the surface while embedded cursors compete with parent controls', () => {
  const { cursor, pointer, engine } = fixture();
  cursor.register(rule('text', 1, Text));
  pointer.update(point);
  const child = new ScopedCursorEngine(cursor, 10);
  child.mount({});
  child.apply(Cell);
  child.activate();
  const release = cursor.claim({ key: 'parent', priority: 20, token: Grabbing });
  child.apply(Pointer);
  release();
  child.deactivate();
  child.activate();
  child.unmount();
  expect(engine.apply.mock.calls).toEqual([[Text], [Cell], [Grabbing], [Pointer], [Text], [Pointer], [Text]]);
  expect(engine.mount).toHaveBeenCalledTimes(1);
  expect(engine.unmount).not.toHaveBeenCalled();
  cursor.dispose();
  expect(engine.unmount).toHaveBeenCalledTimes(1);
});

test('DI owns each mount and rolls back an adapter that fails to start', () => {
  const container = new Container();
  container.registerInstance(Platform.symbol, { warn: jest.fn() });
  container.register(PresentationCommandBus.symbol, PresentationCommandBus, Scope.Singleton);
  installPresentationPlugin(container, PointerPlugin, undefined);
  const unmount = jest.fn();
  container.registerInstance(CursorEngine.symbol, { mount: () => { throw Error('mount failed'); }, unmount });
  expect(() => installPresentationPlugin(container, CursorPlugin, { target: {} })).toThrow('mount failed');
  container.reset();
  expect(unmount).toHaveBeenCalledTimes(1);
});
