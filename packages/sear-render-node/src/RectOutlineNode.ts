import type { PositionRectProps } from '@searsuite/sear-foundation-rect';
import type { RenderContext } from '@searsuite/sear-render-context';
import { VisualNode } from './VisualNode';
import type { NodeProperties } from './types';

/** A batch of exact outlines in a single coordinate space without grid pixel snapping. */
export class RectOutlineNode extends VisualNode<NodeProperties> {
  public constructor(bounds: PositionRectProps, public readonly rects: readonly PositionRectProps[], properties: NodeProperties) {
    super(bounds, { ...properties, skipHit: true });
  }

  public drawScene(context: RenderContext): void {
    if (!this.rects.length) return;
    context.save();
    try {
      context.setStrokeStyle(this.stroke);
      context.setLineWidth(this.properties.strokeWidth ?? 1);
      if (this.lineDash) context.setLineDash(this.lineDash);
      context.beginPath();
      for (const rect of this.rects) context.rect(rect.x, rect.y, rect.width, rect.height);
      context.stroke();
    } finally {
      context.restore();
    }
  }
}
