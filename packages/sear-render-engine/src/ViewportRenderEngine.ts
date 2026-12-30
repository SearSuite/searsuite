import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { RenderContext, type RenderViewportSize } from '@searsuite/sear-render-context';
import { drawRenderLayers, SceneGraph, type NodeProperties, type RenderNode } from '@searsuite/sear-render-node';

/** Logical clipping and retained nodes contributed by a single view. */
export interface ViewportLayer {
  /** Stable layer identity supplied by the contributing view. */
  readonly key: string;
  /** Visible area of this layer in viewport coordinates. */
  readonly clip: PositionRectProps;
  /** Retained drawing nodes in paint order. */
  readonly nodes: readonly RenderNode<NodeProperties>[];
}

/** Retained, viewport-space scene for surfaces without a scrolling document or grid transform. */
@Injectable()
export class ViewportRenderEngine {
  /** Resolves the renderer for one editor mount. */
  public static readonly symbol = Symbol.for('ViewportRenderEngine');
  readonly #context: RenderContext;
  readonly #stage: SceneGraph<NodeProperties>;
  #initialized = false;

  /** Bind a retained scene graph to this editor's rendering context. */
  public constructor(
    @Inject(RenderContext.symbol) context: RenderContext,
    @Inject(SceneGraph.symbol) stage: SceneGraph<NodeProperties>,
  ) {
    this.#context = context;
    this.#stage = stage;
  }

  /** Initializes the borrowed surface once and keeps its backing dimensions in sync. */
  public resize(size: RenderViewportSize): void {
    if (!this.#initialized) {
      this.#context.initialize(size.rasterScale);
      this.#initialized = true;
    }
    this.#context.resize(size.width, size.height, size.rasterScale);
  }

  /** Composite all layers in a single frame, including empty layers that clear stale nodes. */
  public render({ width, height }: RenderViewportSize, layers: readonly ViewportLayer[]): void {
    const context = this.#context;
    context.setViewScale(1);
    context.beginFrame();
    context.clearRect(0, 0, width, height);
    drawRenderLayers(context, layers.map(({ key, clip, nodes }) => {
      this.#stage.updateViewportNodes(key, nodes);
      return { clip, nodes: this.#stage.getPluginNodes(key) };
    }));
  }
}
