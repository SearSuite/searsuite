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
import { paintGridBorderStroke } from './GridBorderStroke';
import { getSelectionGridLineGaps } from './SelectionGridLineGaps';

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
    /** Scene-only copies sort above their drag backing and never participate in editing hits. */
    readonly floating?: boolean;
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
      depth: input.floating ? 3 : 1,
      ...(input.floating ? { skipHit: true } : {}),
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

  /** Projects the existing painted box borders into the structural selection mask. */
  public override getSelectionMaskGaps(viewport: PositionRectProps, pixel: number): readonly PositionRectProps[] {
    const x = Math.max(this.x, viewport.x);
    const y = Math.max(this.y, viewport.y);
    const width = Math.min(this.x + this.width, viewport.x + viewport.width) - x;
    const height = Math.min(this.y + (this.#horizontalViewport?.contentHeight ?? this.height), viewport.y + viewport.height) - y;
    if (width <= 0 || height <= 0) return [];
    const clip = { x, y, width, height };
    return this.#boxes.flatMap((box) => {
      if (!box.borderColor || !box.borderEdges) return [];
      const rect = { x: this.x + box.x, y: this.y + box.y, width: box.width, height: box.height };
      const border = (box.borderWidth ?? 1) * (box.borderWidthInViewUnits ? pixel : 1);
      return getSelectionGridLineGaps(rect, clip, border, box.borderEdges);
    });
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
    let strokes: RichTextBlockBox[] | undefined;
    for (const box of this.#boxes) {
      if (box.borderStroke) {
        if (!viewport || (box.x + box.width >= 0 && box.x <= viewport.width)) (strokes ??= []).push(box);
        continue;
      }
      if (viewport && (box.x + box.width <= 0 || box.x >= viewport.width)) continue;
      if (box.backgroundColor) {
        context.setFillStyle(box.backgroundColor);
        context.beginPath();
        context.rect(origin.x + box.x, origin.y + box.y, box.width, box.height);
        context.fill();
      }
      paintRichTextBoxBorder(context, box, origin);
    }
    if (strokes) for (const box of strokes) {
      const x1 = origin.x + box.x, y1 = origin.y + box.y;
      paintGridBorderStroke(context, { x1, y1, x2: x1 + box.width, y2: y1 + box.height }, box.borderStroke!);
    }
    for (const line of this.#lines) {
      if (line.marker) {
        context.save();
        context.setFont(line.marker.font);
        context.setFillStyle('#364152');
        context.fillText(line.marker.label, origin.x + line.x + line.marker.offset, origin.y + line.y);
        context.restore();
      }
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
