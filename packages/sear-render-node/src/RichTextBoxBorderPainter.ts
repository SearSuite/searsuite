import { type RichTextBlockBox } from '@searsuite/sear-domain-doc';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type RenderContext } from '@searsuite/sear-render-context';

/** Resolves the exact interior strips occupied by the owned borders of a box. */
export function getOwnedBoxBorderRects(
  rect: PositionRectProps,
  border: number,
  edges: NonNullable<RichTextBlockBox['borderEdges']>,
): PositionRectProps[] {
  const { x, y } = rect;
  const width = Math.max(0, rect.width);
  const height = Math.max(0, rect.height);
  const verticalWidth = Math.min(width, Math.max(0, border));
  const horizontalHeight = Math.min(height, Math.max(0, border));
  const borders: PositionRectProps[] = [];
  if (edges.top !== false) borders.push({ x, y, width, height: horizontalHeight });
  if (edges.right !== false) borders.push({ x: x + width - verticalWidth, y, width: verticalWidth, height });
  if (edges.bottom !== false) borders.push({ x, y: y + height - horizontalHeight, width, height: horizontalHeight });
  if (edges.left !== false) borders.push({ x, y, width: verticalWidth, height });
  return borders;
}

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
  context.setFillStyle(box.borderColor);
  context.beginPath();
  for (const rect of getOwnedBoxBorderRects({ x: left, y: top, width, height }, border, box.borderEdges)) {
    context.rect(rect.x, rect.y, rect.width, rect.height);
  }
  context.fill();
}
