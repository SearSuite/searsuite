import type { RenderContext } from '@searsuite/sear-render-context';
import { drawRenderLayers, type RenderNode, type NodeProperties } from '@searsuite/sear-render-node';

type Nodes = readonly RenderNode<NodeProperties>[];

/** Paints a camera-relative background followed by the world scene and unindexed interaction overlays. */
export function renderSpatialFrame(
  context: RenderContext,
  frame: { camera: { x: number; y: number; zoom: number }; viewport: { width: number; height: number } },
  background: Nodes, visible: Nodes, overlay: Nodes,
): void {
  const { x, y, zoom } = frame.camera;
  context.setViewScale(zoom);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.beginFrame();
  context.clearRect(0, 0, frame.viewport.width / zoom, frame.viewport.height / zoom);
  drawRenderLayers(context, [{ nodes: background }]);
  context.setTransform(1, 0, 0, 1, -x, -y);
  try {
    for (const node of visible) node.drawScene(context);
    drawRenderLayers(context, [{ nodes: overlay }]);
  } finally {
    context.setTransform(1, 0, 0, 1, 0, 0);
  }
}
