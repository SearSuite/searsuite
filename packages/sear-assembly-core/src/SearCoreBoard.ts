import { type BoardDocumentState } from '@searsuite/sear-domain-board';
import { PositionRect } from '@searsuite/sear-foundation-rect';
import { type HexColor } from '@searsuite/sear-foundation-utils';
import {
  type EmbeddedEditorReference,
  EmbeddedEditorViewRegistry,
  EmbeddedEditorViewSlot,
  RenderContext,
} from '@searsuite/sear-render-context';
import { SceneGraph, type NodeProperties, type Tree } from '@searsuite/sear-render-node';
import { type BoardCamera } from './BoardCamera';
import { BoardRenderNode } from './BoardRenderNode';
import { type FrameDirtyTracker } from '@searsuite/sear-render-node';

/** Board presentation consumes committed placements and projects the unbounded camera. */
export class SearCoreBoard {
  public static readonly symbol = Symbol.for('SearCoreBoard');
  readonly #nodes = new Map<string, BoardRenderNode>();

  public constructor(
    private readonly stage: SceneGraph<NodeProperties>,
    private readonly tree: Tree<PositionRect<HexColor>>,
    private readonly dirty: FrameDirtyTracker,
    private readonly context: RenderContext,
    private readonly views: EmbeddedEditorViewRegistry,
    private readonly camera: BoardCamera,
    private readonly ancestry: readonly EmbeddedEditorReference[],
    private viewport: { width: number; height: number; rasterScale: number },
  ) {}

  /** Reconciles only changed spatial records and grows the spatial index to negative coordinates as needed. */
  public reconcile(state: BoardDocumentState): void {
    let boundary = this.tree.getBoundary();
    for (const node of state.nodes)
      boundary = PositionRect.merge(boundary, new PositionRect(node.x, node.y, node.width, node.height));
    const previous = this.tree.getBoundary();
    if (
      boundary.x !== previous.x ||
      boundary.y !== previous.y ||
      boundary.width !== previous.width ||
      boundary.height !== previous.height
    )
      this.tree.updateBoundary(boundary);
    const remaining = new Set(this.#nodes.keys());
    for (const node of state.nodes) {
      remaining.delete(node.id);
      const existing = this.#nodes.get(node.id);
      if (
        existing &&
        Object.keys(node).every((key) => node[key as keyof typeof node] === existing.node[key as keyof typeof node])
      )
        continue;
      const slot =
        existing?.slot ??
        new EmbeddedEditorViewSlot(this.views, { type: node.type, resourceId: node.resourceId }, this.ancestry);
      const next = new BoardRenderNode(node, slot);
      this.#nodes.set(node.id, next);
      this.stage.addPluginNode(node.id, next, { markDirty: false });
    }
    for (const id of remaining) {
      this.stage.markRemovePluginNode(id, { markDirty: false });
      this.#nodes.get(id)?.slot.destroy();
      this.#nodes.delete(id);
    }
  }

  /** Resizes the Board target without changing its camera or document. */
  public resize(viewport: { width: number; height: number; rasterScale: number }): void {
    this.viewport = viewport;
    this.context.resize(viewport.width, viewport.height, viewport.rasterScale);
  }

  /** Renders only nodes intersecting the current world viewport. */
  public render(): void {
    const { width, height } = this.viewport;
    const { x, y, zoom } = this.camera.read();
    const context = this.context;
    context.setViewScale(zoom);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.beginFrame();
    context.clearRect(0, 0, width / zoom, height / zoom);
    context.beginPath();
    context.rect(0, 0, width / zoom, height / zoom);
    context.setFillStyle('#f4f5f7');
    context.fill();
    context.setTransform(1, 0, 0, 1, -x, -y);
    try {
      const visible = new PositionRect<HexColor>(x, y, width / zoom, height / zoom);
      for (const node of this.stage.query(visible)) node.drawScene(context);
    } finally {
      context.setTransform(1, 0, 0, 1, 0, 0);
      this.dirty.clear();
    }
  }

  public destroyView(): void {
    this.stage.dispose();
    for (const node of this.#nodes.values()) node.slot.destroy();
    this.#nodes.clear();
  }
}
