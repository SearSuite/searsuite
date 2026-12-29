import type { PositionRectProps } from '@searsuite/sear-foundation-rect';
import { appendCirclePath, type RenderContext } from '@searsuite/sear-render-context';
import { VisualNode } from './VisualNode';
import type { NodeProperties } from './types';

/** A viewport-bounded lattice, batched by row to avoid a scene entry per dot. */
export class DotGridNode extends VisualNode<NodeProperties> {
  public constructor(nodeKey: string, private readonly grid: PositionRectProps & { spacing: number; radius: number }, fill: string) {
    super({ x: 0, y: 0, width: grid.width, height: grid.height }, { nodeKey, fill, skipHit: true });
  }

  public drawScene(context: RenderContext): void {
    const { x, y, width, height, spacing, radius } = this.grid;
    if (!(spacing > 0 && radius > 0)) return;
    context.save();
    try {
      context.setFillStyle(this.fill);
      for (let dotY = y; dotY <= height + radius; dotY += spacing) {
        context.beginPath();
        for (let dotX = x; dotX <= width + radius; dotX += spacing) appendCirclePath(context, dotX, dotY, radius);
        context.fill();
      }
    } finally {
      context.restore();
    }
  }
}
