import { overlayDamage } from '../src/SheetOverlayDamage';

const viewport = [960, 653];
const range = { x: 313, y: 81, width: 81, height: 156, padding: 2, paint: 'shade' };
const header = { ...range, x: 0, width: 50, paint: 'header' };
const coordinates = (damage: ReturnType<typeof overlayDamage>) =>
  damage.map(({ x, y, width, height }) => [x, y, width, height]);

describe('selection overlay damage', () => {
  it('limits a one-row extension to the old edge and new row in the body and header', () => {
    const next = [range, header].map((box) => ({ ...box, height: box.height + 20 }));
    expect(coordinates(overlayDamage([range, header], next, viewport))).toEqual([
      [311, 235, 85, 24],
      [0, 235, 52, 24],
    ]);
  });

  it('leaves a selection that returned to its painted position alone, and erases a removed duplicate', () => {
    expect(overlayDamage([range], [range], viewport)).toHaveLength(0);
    expect(coordinates(overlayDamage([range, range], [range], viewport))).toEqual([[311, 79, 85, 160]]);
  });

  it('repaints the visible old and new extents when a clipped decoration moves', () => {
    const moved = { ...range, x: 950, y: 650 };
    expect(coordinates(overlayDamage([range], [moved], viewport))).toEqual([
      [311, 79, 85, 160],
      [948, 648, 12, 5],
    ]);
  });
});
