import {
  layoutNavigation,
  navigationFrame,
  navigationHit,
  navigationOffset,
} from '../src/base/runtimePlugin/navigation/BaseBookNavigationLayout';

const tables = Array.from({ length: 1000 }, (_, index) => ({
  id: String(index),
  name: String(index),
  expanded: true,
  views: [{ id: 'v', name: 'Calendar', type: 'calendar' as const }],
}));
const layout = layoutNavigation({ tableId: '999', viewId: 'v', tables });
const viewport = { width: 400, height: 124, navigationWidth: 240, rasterScale: 2, scrollTop: 22 };

test('only visible rows are projected and partial rows use identical paint and hit coordinates', () => {
  const frame = navigationFrame(layout, viewport, 1);
  expect(frame.rows.map((row) => row.top)).toEqual([-22, 10, 42, 74, 106]);
  expect(frame.rows[1]).toMatchObject({ hovered: true, viewId: 'v', type: 'calendar' });
  expect(frame.thumb).toBeDefined();
  const hit = (x: number, y: number) => navigationHit(viewport, layout.rows.length, x, y);
  expect([hit(8, 0), hit(20, 9), hit(20, 10), hit(90, 123)]).toEqual([0, 0, 1, 4]);
  expect([hit(7, 0), hit(232, 0), hit(10, -1), hit(10, 124)]).toEqual([-1, -1, -1, -1]);
  expect(navigationFrame(layout, { ...viewport, height: 32, scrollTop: 0 }, -1).rows.map((row) => row.top)).toEqual([0]);
});

test('reveal and clamping keep the selected row visible, including collapsed and empty tables', () => {
  const scrollTop = navigationOffset(layout, viewport.height, 0, true);
  expect(scrollTop).toBe(63876);
  const frame = navigationFrame(layout, { ...viewport, scrollTop }, -1);
  expect(frame.rows.at(-1)).toMatchObject({ selected: true, tableId: '999', viewId: 'v', top: 92 });
  const collapsed = layoutNavigation({ tableId: '0', viewId: 'v', tables: [{ ...tables[0], expanded: false }] });
  expect(collapsed.selected).toBe(0);
  expect(navigationOffset(collapsed, viewport.height, scrollTop, false)).toBe(0);
  const empty = layoutNavigation({ tableId: null, viewId: null, tables: [] });
  expect(navigationFrame(empty, viewport, -1)).toMatchObject({ empty: true, rows: [] });
});
