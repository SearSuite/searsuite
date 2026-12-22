import { tableSizeAtDelta } from '../src/doc/runtimePlugin/table/DocTableSizeGeometry';

const boundaries = [0, 20, 50, 100];
const axis = { count: 3, defaultSize: 30, boundary: (count: number) => boundaries[count] };

test('table edge dragging snaps to measured cell boundaries and uses the default for appended cells', () => {
  expect(tableSizeAtDelta(axis, -24)).toBe(3);
  expect(tableSizeAtDelta(axis, -26)).toBe(2);
  expect(tableSizeAtDelta(axis, -70)).toBe(1);
  expect(tableSizeAtDelta(axis, -1000)).toBe(1);
  expect(tableSizeAtDelta(axis, 14)).toBe(3);
  expect(tableSizeAtDelta(axis, 16)).toBe(4);
  expect(tableSizeAtDelta(axis, 62)).toBe(5);
});
