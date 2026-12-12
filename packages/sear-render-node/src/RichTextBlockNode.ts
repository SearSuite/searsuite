import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { RenderContext } from '@searsuite/sear-render-context';
import { type RichTextBlockBox } from '@searsuite/sear-domain-doc';

import { type ClipRegion } from './Node';
import {
  type RichTextBlockId,
  type RichTextRenderLine,
} from './RichTextRenderNodeTypes';
import { RichTextLineRenderer } from './RichTextLinePainter';
import { applyClip } from './RichTextRenderNodeUtils';
import { RichTextVisualNode } from './RichTextVisualNode';

/** Scene node that indexes and draws one top-level rich-text block. */
export class RichTextBlockNode extends RichTextVisualNode {
  readonly #lines: readonly RichTextRenderLine[];
  readonly #font: string;
  readonly #lineRenderer: RichTextLineRenderer;
  readonly #boxes: readonly RichTextBlockBox[];

  /** Creates a block-level rich-text scene node. */
  public constructor(input: {
    readonly block: { readonly id: RichTextBlockId; readonly index: number };
    readonly lines: readonly RichTextRenderLine[];
    readonly font: string;
    readonly rect: PositionRectProps;
    readonly origin?: Pick<PositionRectProps, 'x' | 'y'>;
    readonly lineRenderer: RichTextLineRenderer;
    readonly boxes?: readonly RichTextBlockBox[];
  }) {
    super({
      rect: input.rect,
      nodeKey: input.block.id,
      renderRole: 'block',
      semanticRole: 'block',
      depth: 1,
      blockId: input.block.id,
      blockIndex: input.block.index,
    });
    const blockTop = input.rect.y - (input.origin?.y ?? 0);
    // Keep line coordinates local to the block. Retained nodes can then move
    // with an updated positionRect without carrying stale document-space y's.
    this.#lines = input.lines.map((line) => ({ ...line, y: line.y - blockTop }));
    this.#font = input.font;
    this.#lineRenderer = input.lineRenderer;
    this.#boxes = input.boxes ?? [];
  }

  /** Draws all visible text runs inside this block. */
  public drawScene(context: RenderContext, clipRegion?: ClipRegion): void {
    // debugger;
    context.save();
    applyClip(context, clipRegion);
    const origin = { x: this.positionRect.x, y: this.positionRect.y };
    for (const box of this.#boxes) {
      if (box.backgroundColor) {
        context.setFillStyle(box.backgroundColor);
        context.beginPath();
        context.rect(origin.x + box.x, origin.y + box.y, box.width, box.height);
        context.fill();
      }
      if (box.borderColor) {
        const border = box.borderWidth ?? 1;
        context.setStrokeStyle(box.borderColor);
        context.setLineWidth(border);
        const left = origin.x + box.x + border / 2;
        const top = origin.y + box.y + border / 2;
        const right = left + Math.max(0, box.width - border);
        const bottom = top + Math.max(0, box.height - border);
        if (!box.borderEdges) {
          context.strokeRect(left, top, right - left, bottom - top);
        } else {
          context.beginPath();
          if (box.borderEdges.top !== false) {
            context.moveTo(left, top);
            context.lineTo(right, top);
          }
          if (box.borderEdges.right !== false) {
            context.moveTo(right, top);
            context.lineTo(right, bottom);
          }
          if (box.borderEdges.bottom !== false) {
            context.moveTo(left, bottom);
            context.lineTo(right, bottom);
          }
          if (box.borderEdges.left !== false) {
            context.moveTo(left, top);
            context.lineTo(left, bottom);
          }
          context.stroke();
        }
      }
    }
    for (const line of this.#lines) {
      this.#lineRenderer.paint(context, { line, origin, font: this.#font });
    }
    context.restore();
  }
}
