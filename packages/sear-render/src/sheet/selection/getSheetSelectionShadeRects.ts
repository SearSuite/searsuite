import { PositionRect, type PositionRectProps } from '@searsuite/sear-foundation-rect';

/** Splits a selection into disjoint shade bands around its active cell or merged cell. */
export function getSheetSelectionShadeRects(
  selection: PositionRectProps,
  active: PositionRectProps | null,
): PositionRect[] {
  if (selection.width <= 0 || selection.height <= 0) return [];
  const right = selection.x + selection.width;
  const bottom = selection.y + selection.height;
  const left = Math.max(selection.x, active?.x ?? right);
  const top = Math.max(selection.y, active?.y ?? bottom);
  const activeRight = Math.min(right, active ? active.x + active.width : right);
  const activeBottom = Math.min(bottom, active ? active.y + active.height : bottom);
  if (left >= activeRight || top >= activeBottom) {
    return [new PositionRect(selection.x, selection.y, selection.width, selection.height)];
  }
  return [
    new PositionRect(selection.x, selection.y, selection.width, top - selection.y),
    new PositionRect(selection.x, activeBottom, selection.width, bottom - activeBottom),
    new PositionRect(selection.x, top, left - selection.x, activeBottom - top),
    new PositionRect(activeRight, top, right - activeRight, activeBottom - top),
  ].filter((rect) => rect.width > 0 && rect.height > 0);
}
