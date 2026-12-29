import type { RenderContext } from '@searsuite/sear-render-context';
import { RenderNode } from './RenderNode';
import type { NodeProperties } from './types';

/** Visual nodes leave hit testing to the owner and clearing to the render pass. */
export abstract class VisualNode<T extends NodeProperties> extends RenderNode<T> {
  public drawHit(_context: RenderContext): void {}

  public clear(_context: RenderContext): void {}
}
