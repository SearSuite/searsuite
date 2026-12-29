import { PositionRect, type PositionRectProps } from '@searsuite/sear-foundation-rect';
import type { CoordinatePoint, RenderContext } from '@searsuite/sear-render-context';
import { applyClip, resolveOverlayClip } from './applyClip';
import type { RenderNode } from './RenderNode';
import type { NodeProperties } from './types';

/** Ordered scene contributions. Clip coordinates belong to the parent, before the local offset. */
export interface RenderLayer {
  readonly nodes: readonly RenderNode<NodeProperties>[];
  readonly clip?: PositionRectProps;
  readonly offset?: CoordinatePoint;
}

/** Draws borrowed scene nodes without reparenting them or changing their hit geometry. */
export function drawRenderLayers(context: RenderContext, layers: readonly RenderLayer[]): void {
  for (const { nodes, clip, offset } of layers) {
    if (!nodes.length || (clip && (clip.width <= 0 || clip.height <= 0))) continue;
    context.save();
    try {
      if (clip) applyClip(context, new PositionRect(clip.x, clip.y, clip.width, clip.height));
      if (offset) context.translate(offset.x, offset.y);
      for (const node of nodes) node.drawScene(context, resolveOverlayClip(node.properties));
    } finally {
      context.restore();
    }
  }
}
