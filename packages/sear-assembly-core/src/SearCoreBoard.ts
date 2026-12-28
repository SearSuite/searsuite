import {
  sameBoardResource,
  validateBoardNode,
  type BoardDocumentState,
  type BoardNode,
} from '@searsuite/sear-domain-board';
import { PositionRect, type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { SearError } from '@searsuite/sear-foundation-error';
import { type HexColor } from '@searsuite/sear-foundation-utils';
import {
  type EmbeddedEditorReference,
  EmbeddedEditorViewRegistry,
  EmbeddedEditorViewSlot,
  RenderContext,
  type RenderViewportSize,
  projectViewToWorld,
  type EventWithOffset,
} from '@searsuite/sear-render-context';
import { SceneGraph, type Node, type NodeProperties, type Tree } from '@searsuite/sear-render-node';
import { type ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';
import { type BoardPresentationExtension, type BoardViewFrame } from './BoardPresentationExtension';
import { type BoardCamera } from './BoardCamera';
import { BoardRenderNode } from './BoardRenderNode';
import { getBoardCardPaintOutset } from './BoardCardStyle';
import { type FrameDirtyTracker } from '@searsuite/sear-render-node';

/** Board presentation consumes committed placements and projects the unbounded camera. */
export class SearCoreBoard {
  public static readonly symbol = Symbol.for('SearCoreBoard');
  readonly #nodes = new Map<string, BoardRenderNode>();
  readonly #disposeRemoval: () => void;
  readonly #disposeResourceRemoval: () => void;
  #assertWrite: (() => void) | undefined;
  #teardownToken: object | undefined;

  readonly #stage: SceneGraph<NodeProperties>;
  readonly #tree: Tree<PositionRect<HexColor>>;
  readonly #dirty: FrameDirtyTracker;
  readonly #context: RenderContext;
  readonly #embeddedViews: EmbeddedEditorViewRegistry;
  readonly #camera: BoardCamera;
  readonly #ancestry: readonly EmbeddedEditorReference[];
  #viewport: RenderViewportSize;
  readonly #extensions: ViewExtensionRegistry<SearCoreBoard, NodeProperties, BoardPresentationExtension>;

  public constructor(
    stage: SceneGraph<NodeProperties>,
    tree: Tree<PositionRect<HexColor>>,
    dirty: FrameDirtyTracker,
    context: RenderContext,
    embeddedViews: EmbeddedEditorViewRegistry,
    camera: BoardCamera,
    ancestry: readonly EmbeddedEditorReference[],
    viewport: RenderViewportSize,
    extensions: ViewExtensionRegistry<SearCoreBoard, NodeProperties, BoardPresentationExtension>,
  ) {
    this.#stage = stage;
    this.#tree = tree;
    this.#dirty = dirty;
    this.#context = context;
    this.#embeddedViews = embeddedViews;
    this.#camera = camera;
    this.#ancestry = ancestry;
    this.#viewport = viewport;
    this.#extensions = extensions;
    this.#disposeRemoval = this.#extensions.subscribeRemovals((view) => {
      this.#stage.markRemovePluginNode(`board:view:${view.key.key}`, { markDirty: false });
    });
    this.#disposeResourceRemoval = this.#embeddedViews.subscribeRemovals((type) => {
      const disposal = new EditorLifecycleStack();
      for (const [id, node] of this.#nodes)
        if (node.node.type === type) disposal.add(() => this.#removePlacement(id, node));
      disposal.dispose();
    });
  }

  /** Guards view mutation and cleanup after the composition root finishes setup. */
  public enforceViewBoundary(assertWrite: () => void, token: object): void {
    if (this.#assertWrite) throw new SearError('Board view boundary is already installed.');
    this.#assertWrite = assertWrite;
    this.#teardownToken = token;
  }

  /** Reconciles only changed spatial records and grows the spatial index to negative coordinates as needed. */
  public reconcile(state: BoardDocumentState): void {
    this.#assertWrite?.();
    const projections: BoardPresentationExtension[] = [];
    this.#extensions.forEach((view) => {
      if (view.projectPlacement) projections.push(view);
    });
    const nodes = state.nodes
      .filter((node) => this.#embeddedViews.has(node.type))
      .map((placement) => {
        let projected = placement;
        for (const view of projections) {
          const bounds = view.projectPlacement?.({ ...projected });
          if (bounds)
            projected = validateBoardNode({
              ...projected,
              x: bounds.x,
              y: bounds.y,
              width: bounds.width,
              height: bounds.height,
            });
        }
        return projected;
      });
    this.#expandSceneBoundary(nodes);
    const remaining = new Set(this.#nodes.keys());
    for (const node of nodes) {
      remaining.delete(node.id);
      const existing = this.#nodes.get(node.id);
      if (
        existing &&
        Object.keys(node).every((key) => node[key as keyof typeof node] === existing.node[key as keyof typeof node])
      )
        continue;
      const sameResource = existing && sameBoardResource(existing.node, node);
      if (existing && !sameResource) existing.slot.destroy();
      const slot =
        (sameResource ? existing.slot : undefined) ??
        new EmbeddedEditorViewSlot(this.#embeddedViews, { type: node.type, resourceId: node.resourceId }, this.#ancestry);
      const next = new BoardRenderNode(node, slot);
      this.#nodes.set(node.id, next);
      this.#stage.addPluginNode(`board:placement:${node.id}`, next, { markDirty: false });
    }
    for (const id of remaining) this.#removePlacement(id, this.#nodes.get(id)!);
  }

  #removePlacement(id: string, node: BoardRenderNode): void {
    this.#stage.markRemovePluginNode(`board:placement:${id}`, { markDirty: false });
    this.#nodes.delete(id);
    node.slot.destroy();
  }

  /** Initializes every selected presentation extension with the same frame services. */
  public initialize(): void {
    this.#assertWrite?.();
    this.#extensions.forEach((view) => view.initializeView?.(this));
  }

  /** Lets registered views project committed changes before the next frame. */
  public onCommit(): void {
    this.#assertWrite?.();
    this.#extensions.forEach((view) => view.onCommit?.(this));
  }

  /** Returns detached frame geometry for feature view projections. */
  public readFrame(): BoardViewFrame {
    return { camera: this.#camera.read(), viewport: { ...this.#viewport } };
  }

  /** Reads detached projected placement geometry, using the same scene entries as drawing. */
  public readPlacement(id: string): BoardNode | undefined {
    const placement = this.#nodes.get(id)?.node;
    return placement && { ...placement };
  }

  /** Resolves the placement associated with a hit-tested scene target. */
  public readPlacementTarget(target: Node<NodeProperties> | null): BoardNode | undefined {
    return target instanceof BoardRenderNode ? { ...target.node } : undefined;
  }

  /** Queries rendered placements in a world-space region, in drawing order. */
  public queryPlacements(bounds: PositionRectProps): readonly BoardNode[] {
    const region = new PositionRect<HexColor>(bounds.x, bounds.y, bounds.width, bounds.height);
    return this.#stage.query(region).flatMap((node) => (node instanceof BoardRenderNode ? [{ ...node.node }] : []));
  }

  /** Dispatches normalized pointer events in view registration order. */
  public dispatchInput(name: string, origin: EventWithOffset): void {
    const camera = this.#camera.read();
    const point = projectViewToWorld({ x: origin.offsetX, y: origin.offsetY }, camera, camera.zoom);
    const target =
      this.#stage
        .query(new PositionRect(point.x, point.y, 0, 0))
        .filter((node) => !node.properties.skipHit)
        .at(-1) ?? null;
    if (
      !this.#extensions.dispatchInput(name, this, {
        origin,
        target,
        ...(origin.clickCount === undefined ? {} : { clickCount: origin.clickCount }),
      })
    ) {
      origin.preventDefault();
      origin.stopPropagation();
    }
  }

  /** Resizes the Board target without changing its camera or document. */
  public resize(viewport: RenderViewportSize): void {
    this.#assertWrite?.();
    this.#viewport = viewport;
    this.#context.resize(viewport.width, viewport.height, viewport.rasterScale);
    this.#extensions.forEach((view) => view.onResize?.());
  }

  /** Renders only nodes intersecting the current world viewport. */
  public render(): void {
    this.#assertWrite?.();
    const frame = this.readFrame();
    const { width, height } = frame.viewport;
    const { x, y, zoom } = frame.camera;
    this.#extensions.forEach((view) => {
      if (!view.render) return;
      const result = view.render(this);
      const nodes = result ? (Array.isArray(result) ? result : [result]) : [];
      this.#expandSceneBoundary(nodes.map((node) => node.positionRect));
      this.#stage.updateViewportNodes(`board:view:${view.key.key}`, nodes);
    });
    const context = this.#context;
    context.setViewScale(zoom);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.beginFrame();
    context.clearRect(0, 0, width / zoom, height / zoom);
    context.beginPath();
    context.rect(0, 0, width / zoom, height / zoom);
    context.setFillStyle('#f4f5f7');
    context.fill();
    this.#extensions.forEach((view) => {
      if (!view.paintBackground) return;
      context.save();
      try {
        view.paintBackground(context, frame);
      } finally {
        context.restore();
      }
    });
    context.setTransform(1, 0, 0, 1, -x, -y);
    try {
      const outset = getBoardCardPaintOutset(zoom);
      const visible = new PositionRect<HexColor>(
        x - outset,
        y - outset,
        width / zoom + 2 * outset,
        height / zoom + 2 * outset,
      );
      for (const node of this.#stage.query(visible)) node.drawScene(context);
      this.#extensions.forEach((view) => {
        if (!view.paintOverlay) return;
        context.save();
        try {
          view.paintOverlay(context, frame);
        } finally {
          context.restore();
        }
      });
    } finally {
      context.setTransform(1, 0, 0, 1, 0, 0);
      this.#dirty.clear();
    }
  }

  #expandSceneBoundary(rects: readonly { x: number; y: number; width: number; height: number }[]): void {
    const previous = this.#tree.getBoundary();
    let boundary = previous;
    for (const rect of rects)
      boundary = PositionRect.merge(boundary, new PositionRect(rect.x, rect.y, rect.width, rect.height));
    if (
      boundary.x !== previous.x ||
      boundary.y !== previous.y ||
      boundary.width !== previous.width ||
      boundary.height !== previous.height
    )
      this.#tree.updateBoundary(boundary);
  }

  public destroyView(token?: object): void {
    if (this.#teardownToken && token !== this.#teardownToken)
      throw new SearError('Board view cleanup requires its editor owner.');
    this.#disposeRemoval();
    this.#disposeResourceRemoval();
    this.#stage.dispose();
    for (const node of this.#nodes.values()) node.slot.destroy();
    this.#nodes.clear();
  }
}
