import { type BoardViewFrame } from '@searsuite/sear-assembly-core';

const worldSpacing = 32;
const viewDotRadius = 1.25;

/** Resolves the visible lattice in camera-relative world units with stable world alignment. */
export function resolveBoardGridGeometry({ camera, viewport }: BoardViewFrame) {
  const { zoom } = camera;
  // A power-of-two hierarchy keeps the screen-space density bounded throughout the camera range.
  const spacing = worldSpacing / 2 ** Math.round(Math.log2(zoom));
  const radius = viewDotRadius / zoom;
  function first(origin: number): number {
    const phase = ((origin % spacing) + spacing) % spacing;
    return phase <= radius ? 0 - phase : spacing - phase;
  }
  return {
    spacing,
    radius,
    x: first(camera.x),
    y: first(camera.y),
    width: viewport.width / zoom,
    height: viewport.height / zoom,
  };
}
