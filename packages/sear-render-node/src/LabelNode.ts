import { segmentTextGraphemes } from '@searsuite/sear-domain-doc';
import type { PositionRectProps } from '@searsuite/sear-foundation-rect';
import type { RenderContext } from '@searsuite/sear-render-context';
import { applyClip } from './applyClip';
import type { ClipRegion } from './Node';
import type { NodeProperties } from './types';
import { VisualNode } from './VisualNode';

/** Single-line label with a baseline relative to its bounds and grapheme-safe truncation. */
export class LabelNode extends VisualNode<NodeProperties> {
  public readonly text: string;
  readonly #font: string;
  readonly #measuredWidth: number | undefined;
  readonly #baseline: number;

  public constructor(rect: PositionRectProps, properties: NodeProperties & {
    readonly text: string;
    readonly font: string;
    readonly baseline: number;
    /** Reuse an existing shaped width when the owner already measured the label for placement. */
    readonly measuredWidth?: number;
  }) {
    super(rect, { ...properties, skipHit: true });
    this.text = properties.text;
    this.#font = properties.font;
    this.#measuredWidth = properties.measuredWidth;
    this.#baseline = properties.baseline;
  }

  public drawScene(context: RenderContext, clip?: ClipRegion): void {
    if (!this.text || this.width <= 0) return;
    context.save();
    try {
      applyClip(context, clip);
      context.setFont(this.#font);
      context.setFillStyle(this.properties.textColor ?? '#000000');
      const label = this.#measuredWidth !== undefined && this.#measuredWidth <= this.width
        ? this.text : fitLabel(context, this.text, this.width);
      if (label) context.fillText(label, this.x, this.y + this.#baseline);
    } finally {
      context.restore();
    }
  }
}

function fitLabel(context: RenderContext, text: string, width: number): string {
  if (context.measureText(text).width <= width) return text;
  if (context.measureText('…').width > width) return '';
  const clusters = segmentTextGraphemes(text);
  let low = 0;
  let high = clusters.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (context.measureText(text.slice(0, clusters[mid - 1].end) + '…').width <= width) low = mid;
    else high = mid - 1;
  }
  return text.slice(0, low ? clusters[low - 1].end : 0) + '…';
}
