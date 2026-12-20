import { PositionRect, type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { RenderContext } from '@searsuite/sear-render-context';
import { type DocBlockHorizontalViewport, type RichTextBlockBox } from '@searsuite/sear-domain-doc';

import { type ClipRegion } from './Node';
import {
  type RichTextBlockId,
  type RichTextRenderLine,
} from './RichTextRenderNodeTypes';
import { RichTextLineRenderer } from './RichTextLinePainter';
import { applyClip } from './RichTextRenderNodeUtils';
import { RichTextVisualNode } from './RichTextVisualNode';
import { paintRichTextBoxBorder } from './RichTextBoxBorderPainter';

/** Scene node that indexes and draws one top-level rich-text block. */
export class RichTextBlockNode extends RichTextVisualNode {
  readonly #lines: readonly RichTextRenderLine[];
  readonly #font: string;
  readonly #lineRenderer: RichTextLineRenderer;
  readonly #boxes: readonly RichTextBlockBox[];
  readonly #contentBoxes: ReadonlyMap<string, RichTextBlockBox> | undefined;
  readonly #horizontalViewport: DocBlockHorizontalViewport | undefined;

  /** Creates a block-level rich-text scene node. */
  public constructor(input: {
    readonly block: { readonly id: RichTextBlockId; readonly index: number };
    readonly lines: readonly RichTextRenderLine[];
    readonly font: string;
    readonly rect: PositionRectProps;
    readonly origin?: Pick<PositionRectProps, 'x' | 'y'>;
    readonly lineRenderer: RichTextLineRenderer;
    readonly boxes?: readonly RichTextBlockBox[];
    readonly horizontalViewport?: DocBlockHorizontalViewport;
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
    this.#horizontalViewport = input.horizontalViewport;
    if (this.#boxes.length) {
      const contentBoxes = new Map<string, RichTextBlockBox>();
      for (const box of this.#boxes) {
        if (box.contentPath) contentBoxes.set(box.contentPath.join('.'), box);
      }
      this.#contentBoxes = contentBoxes;
    }
  }

  /** Draws all visible text runs inside this block. */
  public drawScene(context: RenderContext, clipRegion?: ClipRegion): void {
    // debugger;
    context.save();
    applyClip(context, clipRegion);
    const origin = { x: this.positionRect.x, y: this.positionRect.y };
    const viewport = this.#horizontalViewport;
    if (viewport) {
      context.save();
      applyClip(context, new PositionRect(origin.x, origin.y, viewport.width, viewport.contentHeight));
    }
    for (const box of this.#boxes) {
      if (viewport && (box.x + box.width <= 0 || box.x >= viewport.width)) continue;
      if (box.backgroundColor) {
        context.setFillStyle(box.backgroundColor);
        context.beginPath();
        context.rect(origin.x + box.x, origin.y + box.y, box.width, box.height);
        context.fill();
      }
      paintRichTextBoxBorder(context, box, origin);
    }
    for (const line of this.#lines) {
      const box = this.#findContentBox(line.textNodePath);
      if (viewport && box && (box.x + box.width <= 0 || box.x >= viewport.width)) continue;
      const clip = box && (line.x < box.x ||
        line.x + line.chars.reduce((width, char) => width + char.width, 0) > box.x + box.width);
      if (clip) {
        context.save();
        try {
          applyClip(context, new PositionRect(origin.x + box.x, origin.y + box.y, box.width, box.height));
          this.#lineRenderer.paint(context, { line, origin, font: this.#font });
        } finally {
          context.restore();
        }
      } else this.#lineRenderer.paint(context, { line, origin, font: this.#font });
    }
    if (viewport) {
      context.restore();
    }
    context.restore();
  }

  #findContentBox(path: readonly number[]): RichTextBlockBox | undefined {
    if (!this.#contentBoxes?.size) return undefined;
    for (let length = path.length - 1; length > 0; length--) {
      const box = this.#contentBoxes.get(path.slice(0, length).join('.'));
      if (box) return box;
    }
    return undefined;
  }
}
