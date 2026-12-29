import { PositionRect } from '@searsuite/sear-foundation-rect';
import type { HexColor } from '@searsuite/sear-foundation-utils';
import type { NodeProperties } from './types';
import type { RenderContext } from '@searsuite/sear-render-context';
import type { ClipRegion } from './Node';

/** Applies a rectangular or polygonal clip region to the active render context. */
export function applyClip(context: RenderContext, clipRegion?: ClipRegion): void {
  if (!clipRegion || (Array.isArray(clipRegion) && clipRegion.length < 3)) return;
  context.beginPath();
  if (Array.isArray(clipRegion)) {
    context.moveTo(clipRegion[0][0], clipRegion[0][1]);
    for (let index = 1; index < clipRegion.length; index++) {
      context.lineTo(clipRegion[index][0], clipRegion[index][1]);
    }
    context.closePath();
  } else {
    context.rect(clipRegion.x, clipRegion.y, clipRegion.width, clipRegion.height);
  }
  context.clip();
}

/** Converts the clip on a visual contribution into the shared rectangular clipping primitive. */
export function resolveOverlayClip(properties: Pick<NodeProperties, 'overlayClipRect'>): PositionRect<HexColor> | undefined {
  const clip = properties.overlayClipRect;
  return clip && new PositionRect(clip.x, clip.y, clip.width, clip.height);
}
