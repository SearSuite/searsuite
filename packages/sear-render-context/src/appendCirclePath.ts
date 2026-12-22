import { type RenderContext } from './RenderContext';

/** Unit-circle vertices shared by circular and rounded-corner path construction. */
export const circlePathVertices = Array.from({ length: 16 }, (_, index) => {
  const angle = (index * Math.PI) / 8;
  return [Math.cos(angle), Math.sin(angle)] as const;
});

/** Appends a small, closed circular subpath using the common renderer path primitives. */
export function appendCirclePath(context: RenderContext, x: number, y: number, radius: number): void {
  context.moveTo(x + radius, y);
  for (let index = 1; index < circlePathVertices.length; index++) {
    const [dx, dy] = circlePathVertices[index]!;
    context.lineTo(x + radius * dx, y + radius * dy);
  }
  context.closePath();
}
