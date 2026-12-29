import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { appendRoundedRectPath, paintRoundedRectShadow, type RenderContext, type RoundedRectShadow } from '@searsuite/sear-render-context';
import { applyClip, RenderNode, type ClipRegion, type NodeProperties } from '@searsuite/sear-render-node';

const cornerRadius = 8;
const cardPadding = 4;
const blurRadius = 9;
const shadowOffsetY = 2;

/** Paints the floating block's white backing and shadow below its content. */
export class DocBlockDragBackgroundNode extends RenderNode<NodeProperties> {
  readonly #outset: number;
  readonly #shadow: RoundedRectShadow;

  public constructor(nodeKey: string, body: PositionRectProps, viewScale: number) {
    const outset = (blurRadius + shadowOffsetY) / viewScale;
    const paintOutset = outset + cardPadding / viewScale;
    super({
      x: body.x - paintOutset,
      y: body.y - paintOutset,
      width: body.width + 2 * paintOutset,
      height: body.height + 2 * paintOutset,
    }, { nodeKey, depth: 2, skipHit: true });
    this.#outset = outset;
    this.#shadow = {
      radius: cornerRadius / viewScale,
      blurRadius: blurRadius / viewScale,
      offsetX: 0,
      offsetY: shadowOffsetY / viewScale,
      color: [30, 38, 52],
      opacity: 0.12,
    };
  }

  public drawScene(context: RenderContext, clipRegion?: ClipRegion): void {
    const outset = this.#outset;
    const body = { x: this.x + outset, y: this.y + outset, width: this.width - 2 * outset, height: this.height - 2 * outset };
    context.save();
    try {
      applyClip(context, clipRegion);
      paintRoundedRectShadow(context, body, this.#shadow);
      context.beginPath();
      appendRoundedRectPath(context, body, this.#shadow.radius);
      context.setFillStyle('#ffffff');
      context.fill();
    } finally {
      context.restore();
    }
  }

  public drawHit(): void {}
  public clear(): void {}
}
