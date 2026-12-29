import { appendCirclePath, type RenderContext } from '@searsuite/sear-render-context';
import { VisualNode } from './VisualNode';
import type { NodeProperties } from './types';

/** Round handle with an optional outline, positioned by its center. */
export class CircleNode extends VisualNode<NodeProperties> {
  public constructor(x: number, y: number, radius: number, properties: NodeProperties) {
    super({ x: x - radius, y: y - radius, width: radius * 2, height: radius * 2 }, { ...properties, skipHit: true });
  }

  public drawScene(context: RenderContext): void {
    const radius = this.width / 2;
    context.save();
    try {
      context.beginPath();
      appendCirclePath(context, this.x + radius, this.y + radius, radius);
      if (this.fill) {
        context.setFillStyle(this.fill);
        context.fill();
      }
      if (this.stroke && this.strokeWidth > 0) {
        context.setStrokeStyle(this.stroke);
        context.setLineWidth(this.strokeWidth);
        context.stroke();
      }
    } finally {
      context.restore();
    }
  }
}
