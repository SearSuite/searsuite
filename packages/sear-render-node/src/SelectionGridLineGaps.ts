import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type RichTextBlockBox } from '@searsuite/sear-domain-doc';
import { getOwnedBoxBorderRects } from './RichTextBoxBorderPainter';

/** Intersects two rectangles, excluding zero-area intersections. */
function intersect(first: PositionRectProps, second: PositionRectProps): PositionRectProps[] {
  const x = Math.max(first.x, second.x);
  const y = Math.max(first.y, second.y);
  const right = Math.min(first.x + first.width, second.x + second.width);
  const bottom = Math.min(first.y + first.height, second.y + second.height);
  return right > x && bottom > y ? [{ x, y, width: right - x, height: bottom - y }] : [];
}

/** Excludes only the exact painted border strips from the selection tint. */
export function getSelectionGridLineGaps(
  rect: PositionRectProps,
  viewport: PositionRectProps,
  borderWidth: number,
  edges?: RichTextBlockBox['borderEdges'],
): PositionRectProps[] {
  return getOwnedBoxBorderRects(rect, borderWidth, edges ?? {}).flatMap((gap) => intersect(gap, viewport));
}

/** Splits a highlight into disjoint bands outside the union of its grid-line gaps. */
export function excludeSelectionGridLineGaps(rect: PositionRectProps, gaps: readonly PositionRectProps[]): PositionRectProps[] {
  const clipped = gaps.flatMap((gap) => intersect(gap, rect)).sort((a, b) => a.x - b.x);
  if (!clipped.length) return [rect];
  const bottom = rect.y + rect.height;
  const right = rect.x + rect.width;
  const boundaries = [...new Set([rect.y, bottom, ...clipped.flatMap((gap) => [gap.y, gap.y + gap.height])])].sort((a, b) => a - b);
  const result: PositionRectProps[] = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const top = boundaries[i];
    const height = boundaries[i + 1] - top;
    const bandGaps = clipped.filter((gap) => gap.y <= top && gap.y + gap.height > top);
    let left = rect.x;
    for (const gap of bandGaps) {
      if (gap.x > left) result.push({ x: left, y: top, width: gap.x - left, height });
      left = Math.max(left, gap.x + gap.width);
    }
    if (left < right) result.push({ x: left, y: top, width: right - left, height });
  }
  return result;
}
