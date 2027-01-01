import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { RenderContext } from '@searsuite/sear-render-context';

import { drawRenderLayers, type RenderLayer } from './RenderLayer';
import type { CoordinatePoint } from '@searsuite/sear-render-context';
import { RichTextVisualNode } from './RichTextVisualNode';

/** Viewport overlay node that draws transient UI under an identity transform. */
export class ViewportOverlayNode extends RichTextVisualNode {
  readonly #layers: readonly RenderLayer[] | (() => readonly RenderLayer[]);
  readonly #offset: CoordinatePoint | undefined;

  /** Creates a viewport overlay render node. */
  public constructor(input: {
    readonly nodeKey: string;
    readonly rect: PositionRectProps;
    readonly layers: readonly RenderLayer[] | (() => readonly RenderLayer[]);
    readonly offset?: CoordinatePoint;
    readonly depth?: number;
    readonly role?: 'selection' | 'caret';
  }) {
    super({
      rect: input.rect,
      nodeKey: input.nodeKey,
      renderRole: input.role ?? 'selection',
      semanticRole: 'overlay',
      depth: input.depth ?? 10_000,
      isEdit: true,
    });
    this.#layers = input.layers;
    this.#offset = input.offset;
  }

  /** Resolve borrowed nodes after the content pass has reconciled their parents. */
  public get layers(): readonly RenderLayer[] {
    return typeof this.#layers === 'function' ? this.#layers() : this.#layers;
  }

  /** Draws overlay content; the node owns transform isolation for viewport-space plugins. */
  public drawScene(context: RenderContext): void {
    this.beginScene(context, true);
    try {
      if (this.#offset) context.translate(this.#offset.x, this.#offset.y);
      drawRenderLayers(context, this.layers);
    } finally {
      this.endScene(context);
    }
  }
}
