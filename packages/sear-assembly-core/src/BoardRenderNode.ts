import { type BoardNode } from '@searsuite/sear-domain-board';
import { type EmbeddedEditorViewSlot, RenderContext } from '@searsuite/sear-render-context';
import { type NodeProperties, Node } from '@searsuite/sear-render-node';
import { appendBoardCardPath, paintBoardCardShadow } from './BoardCardStyle';

/** A spatial scene node that lazily acquires a reusable child presentation. */
export class BoardRenderNode extends Node<NodeProperties> {
  public constructor(public readonly node: BoardNode, public readonly slot: EmbeddedEditorViewSlot) {
    super(node, { nodeKey: node.id, depth: node.zIndex });
  }

  public drawScene(context: RenderContext): void {
    const rect = this.positionRect;
    context.save();
    try {
      paintBoardCardShadow(context, rect);
      context.beginPath();
      appendBoardCardPath(context, rect);
      context.clip();
      context.setFillStyle('#ffffff');
      context.fill();
      this.slot.render(context, rect);
    } finally {
      context.restore();
    }
  }

  public drawHit(_context: RenderContext): void {}
  public clear(_context: RenderContext): void {}
}
