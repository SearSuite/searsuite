import { PositionRect } from '@searsuite/sear-foundation-rect';
import { type HexColor } from '@searsuite/sear-foundation-utils';

/** Creates a world-space rectangle for one rich-text line/run. */
export function createRichTextRunRect(
  x: number,
  baselineY: number,
  width: number,
  height: number,
  fontAscent: number,
): PositionRect<HexColor> {
  return new PositionRect<HexColor>(x, baselineY - fontAscent, width, height);
}
