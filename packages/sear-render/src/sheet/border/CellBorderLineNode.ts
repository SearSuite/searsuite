import { RenderNode, paintGridBorderStroke, type BorderLineSegment, type ClipRegion } from '@searsuite/sear-render-node';
import { type RenderContext } from '@searsuite/sear-render-context';
import { type CellProperties } from '@searsuite/sear-render-registry';
import { BorderLinePaint } from '@searsuite/sear-plugin-cell-border';
import { type SheetBorderStroke } from '@searsuite/sear-plugin-cell-border';

/** Visual-only custom-border segment, including double and slanted line styles. */
export class CellBorderLineNode extends RenderNode<CellProperties> {
  readonly #line: BorderLineSegment;
  readonly #border: SheetBorderStroke;

  public constructor(line: BorderLineSegment, border: SheetBorderStroke, readonly edgeKey?: string) {
    const padding = 3;
    super(
      {
        x: Math.min(line.x1, line.x2) - padding,
        y: Math.min(line.y1, line.y2) - padding,
        width: Math.abs(line.x2 - line.x1) + padding * 2,
        height: Math.abs(line.y2 - line.y1) + padding * 2,
      },
      { type: 'sheet-cell-border', depth: 2, skipHit: true },
    );
    this.#line = line;
    this.#border = border;
  }
  /** Whether this shared edge still resolves to the same geometry and paint. */
  public matches(line: BorderLineSegment, stroke: SheetBorderStroke): boolean {
    return this.#border.color === stroke.color && this.#border.style === stroke.style &&
      this.#line.x1 === line.x1 && this.#line.x2 === line.x2 && this.#line.y1 === line.y1 && this.#line.y2 === line.y2;
  }

  public drawScene(context: RenderContext, _clipRegion?: ClipRegion): void {
    paintGridBorderStroke(context, this.#line, { ...BorderLinePaint[this.#border.style], color: this.#border.color });
  }
  public clear(context: RenderContext): void {
    const rect = this.positionRect;
    context.clearRect(rect.x, rect.y, rect.width, rect.height);
  }
  public drawHit(): void {}
}
