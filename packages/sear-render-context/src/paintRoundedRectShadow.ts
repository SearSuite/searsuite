import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type RenderContext } from './RenderContext';
import { appendRoundedRectPath } from './appendRoundedRectPath';

/** Shadow geometry in the same logical coordinates as the painted rectangle. */
export interface RoundedRectShadow {
  readonly radius: number;
  readonly blurRadius: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly color: readonly [number, number, number];
  readonly opacity: number;
}

/** Paints a soft rounded shadow with the shared path and alpha-compositing primitives. */
export function paintRoundedRectShadow(
  context: RenderContext,
  rect: PositionRectProps,
  shadow: RoundedRectShadow,
): void {
  if (shadow.opacity <= 0) return;
  const blur = Math.max(0, shadow.blurRadius);
  const layers = Math.max(1, Math.min(16, Math.ceil(blur * context.getViewScale())));
  const [red, green, blue] = shadow.color;
  context.save();
  try {
    for (let index = 0; index < layers; index++) {
      const spread = (blur * (layers - index)) / layers;
      const alpha = (Math.min(1, shadow.opacity) * 2 * (index + 1)) / (layers * (layers + 1));
      context.beginPath();
      appendRoundedRectPath(
        context,
        {
          x: rect.x + shadow.offsetX - spread,
          y: rect.y + shadow.offsetY - spread,
          width: rect.width + 2 * spread,
          height: rect.height + 2 * spread,
        },
        Math.min(shadow.radius, rect.width / 2, rect.height / 2) + spread,
      );
      context.setFillStyle(`rgba(${red},${green},${blue},${alpha})`);
      context.fill();
    }
  } finally {
    context.restore();
  }
}
