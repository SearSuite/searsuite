import { PositionRect, type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type HexColor } from '@searsuite/sear-foundation-utils';
import { RenderContext } from '@searsuite/sear-render-context';

import { type ClipRegion } from './Node';
import { applyClip } from './RichTextRenderNodeUtils';
import { RichTextVisualNode } from './RichTextVisualNode';
import { excludeSelectionGridLineGaps } from './SelectionGridLineGaps';

/** Selection rectangle with an optional presentation color. */
export interface RichTextSelectionRect extends PositionRectProps {
  readonly fillColor?: string;
  /** Leaves the selected block's existing grid lines untinted. */
  readonly preserveGridLines?: boolean;
}

/** Scene node that draws rich-text selection rectangles. */
export class RichTextSelectionNode extends RichTextVisualNode {
  readonly #rects: readonly Readonly<RichTextSelectionRect>[];
  readonly #offset: { readonly x: number; readonly y: number };
  readonly #viewportOverlay: boolean;

  /** Creates a selection overlay node. */
  public constructor(input: {
    readonly nodeKey: string;
    readonly rect: PositionRectProps;
    readonly rects: readonly Readonly<RichTextSelectionRect>[];
    readonly offset?: { readonly x: number; readonly y: number };
    readonly viewportOverlay?: boolean | undefined;
    readonly depth?: number | undefined;
  }) {
    super({
      rect: input.rect,
      nodeKey: input.nodeKey,
      renderRole: 'selection',
      semanticRole: 'selection',
      depth: input.depth ?? 10_010,
      isEdit: true,
    });
    this.#rects = input.rects;
    this.#offset = input.offset ?? { x: 0, y: 0 };
    this.#viewportOverlay = input.viewportOverlay === true;
  }

  /** Draws selection rectangles in world or viewport coordinates. */
  public drawScene(context: RenderContext, clipRegion?: ClipRegion, gridLineGaps?: readonly PositionRectProps[]): void {
    if (this.#rects.length === 0) return;
    this.beginScene(context, this.#viewportOverlay);
    applyClip(context, this.#resolveClipRegion(clipRegion));
    for (const rect of this.#rects) {
      context.setFillStyle(rect.fillColor ?? 'rgba(173, 214, 255, 0.8)');
      context.beginPath();
      if (rect.preserveGridLines && gridLineGaps?.length) {
        for (const region of excludeSelectionGridLineGaps(rect, gridLineGaps)) this.#addRect(context, region);
      } else this.#addRect(context, rect);
      context.fill();
    }
    this.endScene(context);
  }

  /** Lightens the exposed grid lines after the selected content has been painted. */
  public drawGridLineHighlight(context: RenderContext, clipRegion: ClipRegion, gridLineGaps: readonly PositionRectProps[]): void {
    if (!gridLineGaps.length) return;
    this.beginScene(context, this.#viewportOverlay);
    applyClip(context, this.#resolveClipRegion(clipRegion));
    context.beginPath();
    for (const rect of this.#rects) if (rect.preserveGridLines) this.#addRect(context, rect);
    context.clip();
    context.beginPath();
    for (const gap of gridLineGaps) this.#addRect(context, gap);
    context.setFillStyle('rgba(255, 255, 255, 0.45)');
    context.fill();
    this.endScene(context);
  }

  /** World-space regions where text should be painted above the highlight. */
  public getSelectionRects(): readonly Readonly<RichTextSelectionRect>[] {
    return this.#rects;
  }

  #resolveClipRegion(clipRegion?: ClipRegion): ClipRegion | undefined {
    if (!clipRegion || !this.#viewportOverlay) return clipRegion;
    if (Array.isArray(clipRegion)) {
      return clipRegion.map(([x, y]) => [x + this.#offset.x, y + this.#offset.y] as [number, number]);
    }
    return new PositionRect<HexColor>(
      clipRegion.x + this.#offset.x,
      clipRegion.y + this.#offset.y,
      clipRegion.width,
      clipRegion.height,
    );
  }

  #addRect(context: RenderContext, rect: Readonly<PositionRectProps>): void {
    context.rect(rect.x + this.#offset.x, rect.y + this.#offset.y, rect.width, rect.height);
  }
}
