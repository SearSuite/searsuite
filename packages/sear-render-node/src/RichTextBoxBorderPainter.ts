import { type RichTextBlockBox } from '@searsuite/sear-domain-doc';
import { type RenderContext } from '@searsuite/sear-render-context';

/** Paints owned edges as full-length interior strips, keeping adjacent boxes connected. */
export function paintRichTextBoxBorder(
  context: RenderContext,
  box: RichTextBlockBox,
  origin: { readonly x: number; readonly y: number } = { x: 0, y: 0 },
): void {
  if (!box.borderColor) return;
  const border = (box.borderWidth ?? 1) / (box.borderWidthInViewUnits ? context.getViewScale() : 1);
  const left = origin.x + box.x;
  const top = origin.y + box.y;
  const width = Math.max(0, box.width);
  const height = Math.max(0, box.height);
  if (!box.borderEdges) {
    context.setStrokeStyle(box.borderColor);
    context.setLineWidth(border);
    context.strokeRect(left + border / 2, top + border / 2, Math.max(0, width - border), Math.max(0, height - border));
    return;
  }
  const verticalWidth = Math.min(width, Math.max(0, border));
  const horizontalHeight = Math.min(height, Math.max(0, border));
  context.setFillStyle(box.borderColor);
  context.beginPath();
  if (box.borderEdges.top !== false) context.rect(left, top, width, horizontalHeight);
  if (box.borderEdges.right !== false) context.rect(left + width - verticalWidth, top, verticalWidth, height);
  if (box.borderEdges.bottom !== false) context.rect(left, top + height - horizontalHeight, width, horizontalHeight);
  if (box.borderEdges.left !== false) context.rect(left, top, verticalWidth, height);
  context.fill();
}
