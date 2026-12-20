import { AffixNode } from './AffixNode';
import { type NodeProperties } from './types';
import { type RenderContext } from '@searsuite/sear-render-context';
import { type ClipRegion } from './Node';
import { applyClip } from './RichTextRenderNodeUtils';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { defaultSheetHeaderStyle } from './SheetHeaderStyle';

/** Paints the sheet's select-all marker inside the corner's rectangular hit area. */
export class SheetCornerNode<T extends NodeProperties> extends AffixNode<T> {
  public override drawScene(context: RenderContext, clipRegion?: ClipRegion): void {
    context.save();
    applyClip(context, clipRegion);
    super.drawScene(context);

    paintSheetCornerMarker(context, this.positionRect, this.properties.textColor);
    context.restore();
  }
}

/** Paints the shared bottom-right triangular select-all marker. */
export function paintSheetCornerMarker(
  context: RenderContext,
  rect: PositionRectProps,
  color: string = defaultSheetHeaderStyle.cornerMarkerColor,
): void {
  const inset = 4;
  const size = Math.min(12, rect.width - 2 * inset, rect.height - 2 * inset);
  if (size <= 0) return;
  const right = rect.x + rect.width - inset;
  const bottom = rect.y + rect.height - inset;
  context.beginPath();
  context.moveTo(right, bottom - size);
  context.lineTo(right, bottom);
  context.lineTo(right - size, bottom);
  context.closePath();
  context.setFillStyle(color);
  context.fill();
}
