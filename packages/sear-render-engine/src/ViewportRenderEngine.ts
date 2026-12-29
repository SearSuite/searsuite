import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { RenderContext, type RenderViewportSize } from '@searsuite/sear-render-context';
import { drawRenderLayers, SceneGraph, type NodeProperties, type RenderNode } from '@searsuite/sear-render-node';

/** Retained, viewport-space scene for surfaces without a scrolling document or grid transform. */
@Injectable()
export class ViewportRenderEngine {
  /** Resolves the renderer for one editor mount. */
  public static readonly symbol = Symbol.for('ViewportRenderEngine');
  readonly #context: RenderContext;
  readonly #stage: SceneGraph<NodeProperties>;
  #initialized = false;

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

  /** Retains unchanged nodes and paints the visible contribution in the order supplied by the view. */
  public render(key: string, bounds: PositionRectProps, nodes: readonly RenderNode<NodeProperties>[]): void {
    this.#stage.updateViewportNodes(key, nodes);
    const context = this.#context;
    context.setViewScale(1);
    context.beginFrame();
    context.clearRect(bounds.x, bounds.y, bounds.width, bounds.height);
    drawRenderLayers(context, [{ clip: bounds, nodes: this.#stage.getPluginNodes(key) }]);
  }
}
