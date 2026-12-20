import { type LayoutLine } from '@searsuite/sear-domain-doc';
import { type DocBlockLayout, type DocLayoutRect } from './DocLayoutCache';

/** Whether cached block content geometry can be reused. */
export function hasReusableContentLayout(previous: DocBlockLayout, current: DocBlockLayout): boolean {
  return (
    previous.index === current.index &&
    previous.lineEnd - previous.lineStart === current.lineEnd - current.lineStart &&
    previous.rect.x === current.rect.x &&
    previous.rect.width === current.rect.width &&
    previous.rect.height === current.rect.height &&
    previous.horizontalViewport?.offsetX === current.horizontalViewport?.offsetX &&
    previous.horizontalViewport?.contentWidth === current.horizontalViewport?.contentWidth &&
    previous.horizontalViewport?.contentHeight === current.horizontalViewport?.contentHeight &&
    previous.flowHeight === current.flowHeight
  );
}

/** Visual bounds of measured layout lines. */
export function computeLineBounds(lines: readonly LayoutLine[], fallbackTop = 0): DocLayoutRect {
  if (lines.length === 0) return { x: 0, y: fallbackTop, width: 0, height: 0 };

  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;

  lines.forEach((line) => {
    const lineLeft = line.x;
    const lineTop = line.y - line.fontAscent;
    const lineRight = line.x + line.chars.reduce((sum, char) => sum + char.width, 0);
    const lineBottom = lineTop + line.height;
    left = Math.min(left, lineLeft);
    top = Math.min(top, lineTop);
    right = Math.max(right, lineRight);
    bottom = Math.max(bottom, lineBottom);
  });

  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}
