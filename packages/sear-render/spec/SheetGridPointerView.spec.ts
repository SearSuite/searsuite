import { type CoordinateEngine } from '@searsuite/sear-render-coord';
import { CursorToken } from '@searsuite/sear-render-cursor';
import { CellRegion } from '@searsuite/sear-render-registry';
import { SheetGridPointerView } from '../src';
import { mountPointerPlugins } from './mountPointerPlugins';

test('grid hit rules share coordinate priority and refresh the stationary Sheet pointer', () => {
  const engine = { mount: jest.fn(), apply: jest.fn(), unmount: jest.fn() };
  const { pointer, cursor } = mountPointerPlugins({ engine });
  let scroll = 0;
  const coordinates = {
    screenToView: (x: number, y: number) => ({ x: x / 2, y: y / 2 }),
    screenToWorld: (x: number, y: number) => ({ x: x / 2 + scroll, y: y / 2 }),
  } as CoordinateEngine;
  const grid = new SheetGridPointerView(cursor, coordinates, pointer);
  const core = {} as never;
  const event = (region: CellRegion) => ({
    origin: { offsetX: 120, offsetY: 60 },
    target: { properties: { region } },
  } as never);
  grid.onMouseMove(core, event(CellRegion.Grid));
  expect(engine.apply).toHaveBeenLastCalledWith(CursorToken.Cell);
  const unregister = cursor.register({
    key: 'test.feature',
    priority: 25,
    token: CursorToken.Pointer,
    test: (p) => p.x === 60 && p.world.x === 100,
  });
  scroll = 40;
  grid.onPointerRefresh(core, event(CellRegion.Grid));
  expect(engine.apply).toHaveBeenLastCalledWith(CursorToken.Pointer);
  unregister();
  expect(engine.apply).toHaveBeenLastCalledWith(CursorToken.Cell);
  grid.onMouseMove(core, event(CellRegion.RowHeader));
  expect(engine.apply).toHaveBeenLastCalledWith(CursorToken.RowSelect);
  grid.onMouseMove(core, event(CellRegion.ColumnHeader));
  expect(engine.apply).toHaveBeenLastCalledWith(CursorToken.ColumnSelect);
  grid.onMouseLeave();
  expect(engine.apply).toHaveBeenLastCalledWith(CursorToken.Default);
  grid.destroyView();
  expect(pointer.position).toBeUndefined();
  cursor.dispose();
  expect(engine.unmount).toHaveBeenCalledTimes(1);
});
