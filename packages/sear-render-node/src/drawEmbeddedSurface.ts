import { PositionRect, type PositionRectProps } from '@searsuite/sear-foundation-rect';
import type { EmbeddedEditorViewSlot, RenderContext } from '@searsuite/sear-render-context';
import { applyClip } from './applyClip';

/** Composites a child surface from a Board placement or a document block. */
export function drawEmbeddedSurface(context: RenderContext, slot: EmbeddedEditorViewSlot, rect: PositionRectProps): void {
  const target = slot.prepare(context, rect);
  if (target == null) return;
  context.save();
  try {
    applyClip(context, new PositionRect(rect.x, rect.y, rect.width, rect.height));
    context.drawImage(target, rect.x, rect.y, rect.width, rect.height);
  } finally {
    context.restore();
  }
}
