import { VisualNode } from './VisualNode';
import type { NodeProperties } from './types';
import { type RenderContext } from '@searsuite/sear-render-context';
import { horizontalScrollbarGeometry, horizontalScrollbarHeight, type HorizontalScrollbarAppearance } from './HorizontalScrollbar';

/** Shared scrollbar projection for native and embedded tables. */
export class HorizontalScrollbarNode extends VisualNode<NodeProperties> {
  public constructor(nodeKey: string, x: number, y: number, width: number,
    private readonly contentWidth: number, private readonly offsetX: number,
    private readonly appearance: HorizontalScrollbarAppearance) {
    super({ x, y, width, height: horizontalScrollbarHeight }, { nodeKey, skipHit: true });
  }

  public drawScene(context: RenderContext): void {
    const { x, y, width, contentWidth, offsetX, appearance } = this;
    if (contentWidth <= width || width <= 0 || appearance.opacity <= 0) return;
    const { thumbX, thumbWidth } = horizontalScrollbarGeometry(width, contentWidth, offsetX);
    context.save();
    try {
      if (appearance.expanded) {
        context.setFillStyle(`rgba(0, 0, 0, ${0.07 * appearance.opacity})`);
        paintCapsule(context, x, y, width, horizontalScrollbarHeight);
      }
      const thumbHeight = appearance.expanded ? 10 : 6;
      const alpha = appearance.dragging ? 0.65 : appearance.expanded ? 0.5 : 0.38;
      context.setFillStyle(`rgba(0, 0, 0, ${alpha * appearance.opacity})`);
      paintCapsule(context, x + thumbX, y + (horizontalScrollbarHeight - thumbHeight) / 2, thumbWidth, thumbHeight);
    } finally {
      context.restore();
    }
  }
}

/** Draws rounded caps using the path primitives supported by every render backend. */
function paintCapsule(context: RenderContext, x: number, y: number, width: number, height: number): void {
  if (width <= 0 || height <= 0) return;
  const radius = Math.min(width, height) / 2;
  const centerY = y + height / 2;
  context.beginPath();
  context.moveTo(x + width - radius, centerY - radius);
  const segments = 10;
  for (let i = 1; i <= segments; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / segments;
    context.lineTo(x + width - radius + radius * Math.cos(angle), centerY + radius * Math.sin(angle));
  }
  for (let i = 0; i <= segments; i++) {
    const angle = Math.PI / 2 + i * Math.PI / segments;
    context.lineTo(x + radius + radius * Math.cos(angle), centerY + radius * Math.sin(angle));
  }
  context.closePath();
  context.fill();
}
