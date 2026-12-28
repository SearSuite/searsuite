import { type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type EmbeddedEditorViewSlot, type RenderContext } from '@searsuite/sear-render-context';
import { RichTextVisualNode, applyClip, type ClipRegion } from '@searsuite/sear-render-node';

/** Paints an embedded Board through the same presentation slot used by Board nodes. */
export class DocBoardBlockNode extends RichTextVisualNode {
  readonly #slot: EmbeddedEditorViewSlot;

  public constructor(block: DocBlockLayout, rect: PositionRectProps, slot: EmbeddedEditorViewSlot) {
    super({
      rect,
      nodeKey: block.id,
      blockId: block.id,
      blockIndex: block.index,
      renderRole: 'block',
      semanticRole: 'board',
      depth: 1,
    });
    this.#slot = slot;
  }

  public drawScene(context: RenderContext, clip?: ClipRegion): void {
    context.save();
    try {
      applyClip(context, clip);
      this.#slot.render(context, this.positionRect);
    } finally {
      context.restore();
    }
  }
}
