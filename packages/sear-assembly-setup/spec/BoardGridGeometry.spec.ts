import { resolveBoardGridGeometry } from '../src/board/runtimePlugin/grid/BoardGridGeometry';

const viewport = { width: 1400, height: 850, rasterScale: 1 };

describe('Board dot lattice', () => {
  it('keeps the same world origin through signed panning and partial dots at viewport edges', () => {
    const geometry = (x: number, y: number) => resolveBoardGridGeometry({ camera: { x, y, zoom: 1 }, viewport });
    expect(geometry(0, 0)).toMatchObject({ x: 0, y: 0, spacing: 32, radius: 1.25 });
    expect(geometry(12, -9)).toMatchObject({ x: 20, y: 9 });
    expect(geometry(-32, 64)).toMatchObject({ x: 0, y: 0 });
    expect(geometry(32.5, -63.5)).toMatchObject({ x: -0.5, y: -0.5 });
    expect(geometry(1e12 + 12, -1e12 - 9)).toMatchObject({ x: 20, y: 9 });
  });

  it('maintains bounded spacing and constant view-sized dots throughout the camera range', () => {
    for (const zoom of [0.1, 0.125, 0.25, 0.4, 0.5, 0.7, 1, 1.25, 2, 3, 4]) {
      const camera = { x: -117, y: 49, zoom };
      const grid = resolveBoardGridGeometry({ camera, viewport });
      const gap = grid.spacing * zoom;
      expect(gap).toBeGreaterThan(22);
      expect(gap).toBeLessThan(46);
      expect(grid.radius * zoom).toBeCloseTo(1.25);
      expect((camera.x + grid.x) / grid.spacing).toBeCloseTo(Math.round((camera.x + grid.x) / grid.spacing));
      expect((camera.y + grid.y) / grid.spacing).toBeCloseTo(Math.round((camera.y + grid.y) / grid.spacing));
      expect(grid.width * zoom).toBeCloseTo(viewport.width);
      expect(resolveBoardGridGeometry({ camera, viewport: { ...viewport, rasterScale: 2 } })).toEqual(grid);
    }
  });
});
