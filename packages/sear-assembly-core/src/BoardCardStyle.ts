import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { appendRoundedRectPath, paintRoundedRectShadow, type RenderContext } from '@searsuite/sear-render-context';

const cornerRadius = 8;
const shadowBlur = 8;
const shadowOffsetY = 2;
const shadowColor = [30, 38, 52] as const;
const shadowOpacity = 0.18;

/** Appends the common Board resource card contour in world coordinates. */
export function appendBoardCardPath(context: RenderContext, rect: PositionRectProps): void {
  appendRoundedRectPath(context, rect, cornerRadius / context.getViewScale());
}

/** Draws the resource card shadow beneath the clipped child viewport. */
export function paintBoardCardShadow(context: RenderContext, rect: PositionRectProps): void {
  const zoom = context.getViewScale();
  paintRoundedRectShadow(context, rect, {
    radius: cornerRadius / zoom,
    blurRadius: shadowBlur / zoom,
    offsetX: 0,
    offsetY: shadowOffsetY / zoom,
    color: shadowColor,
    opacity: shadowOpacity,
  });
}

/** Includes the complete shadow in viewport culling without changing hit geometry. */
export function getBoardCardPaintOutset(zoom: number): number {
  return (shadowBlur + shadowOffsetY) / zoom;
}
