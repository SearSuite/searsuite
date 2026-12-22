import { type RenderContext } from './RenderContext';

const circleVertices = Array.from({ length: 15 }, (_, index) => {
  const angle = ((index + 1) * Math.PI) / 8;
  return [Math.cos(angle), Math.sin(angle)] as const;
});

/** Appends a small, closed circular subpath using the common renderer path primitives. */
export function appendCirclePath(context: RenderContext, x: number, y: number, radius: number): void {
  context.moveTo(x + radius, y);
  for (const [dx, dy] of circleVertices) context.lineTo(x + radius * dx, y + radius * dy);
  context.closePath();
}
