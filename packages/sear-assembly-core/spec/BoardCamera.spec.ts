import { BoardCamera } from '../src/BoardCamera';
import { projectViewToWorld } from '@searsuite/sear-render-context';

describe('BoardCamera', () => {
  it('pans across zero and keeps the cursor world position anchored during zoom', () => {
    const camera = new BoardCamera();
    camera.pan({ x: -140, y: -75 });
    expect(camera.read()).toEqual({ x: -140, y: -75, zoom: 1 });
    const anchor = { x: 240, y: 160 };
    const world = projectViewToWorld(anchor, camera.read(), 1);
    camera.zoom(2, anchor);
    expect(projectViewToWorld(anchor, camera.read(), 2)).toEqual(world);
    camera.zoom(100, anchor);
    expect(camera.read().zoom).toBe(4);
    camera.zoom(0.001, anchor);
    expect(camera.read().zoom).toBe(0.1);
    const before = camera.read();
    expect(() => camera.pan({ x: NaN, y: 0 })).toThrow();
    expect(camera.read()).toEqual(before);
  });
});
