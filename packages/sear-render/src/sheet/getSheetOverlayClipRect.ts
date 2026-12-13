import type { ScrollManager } from '@searsuite/sear-render-scroll';

/** Clips scrolling grid overlays to the area below and to the right of the headers. */
export function getSheetOverlayClipRect(scroll: ScrollManager, offsetX: number, offsetY: number) {
  const { x, y } = scroll.getState();
  const [width, height] = scroll.getShape();
  return {
    x: x + offsetX,
    y: y + offsetY,
    width: Math.max(0, width - offsetX),
    height: Math.max(0, height - offsetY),
  };
}
