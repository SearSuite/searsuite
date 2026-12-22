import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type RenderContext } from './RenderContext';
import { circlePathVertices } from './appendCirclePath';

const cornerArcs = [12, 0, 4, 8].map((start) =>
  Array.from({ length: 5 }, (_, index) => circlePathVertices[(start + index) % circlePathVertices.length]!),
);

/** Appends a closed rounded rectangle with a radius clamped to the frame's size. */
export function appendRoundedRectPath(context: RenderContext, rect: PositionRectProps, radius: number): void {
  const { x, y, width, height } = rect;
  const cornerRadius = Math.max(0, Math.min(radius, width / 2, height / 2));
  if (!cornerRadius) {
    context.rect(x, y, width, height);
    return;
  }

  const right = x + width;
  const bottom = y + height;
  const centers = [
    [right - cornerRadius, y + cornerRadius],
    [right - cornerRadius, bottom - cornerRadius],
    [x + cornerRadius, bottom - cornerRadius],
    [x + cornerRadius, y + cornerRadius],
  ] as const;
  context.moveTo(right - cornerRadius, y);
  for (const [index, [centerX, centerY]] of centers.entries()) {
    for (const [dx, dy] of cornerArcs[index]!) {
      context.lineTo(centerX + dx * cornerRadius, centerY + dy * cornerRadius);
    }
  }
  context.closePath();
}
