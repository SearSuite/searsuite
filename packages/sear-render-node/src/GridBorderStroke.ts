import { type RichTextBorderStroke } from '@searsuite/sear-domain-doc';
import { type RenderContext } from '@searsuite/sear-render-context';

/** Exact world-coordinate segment used by a table border. */
export interface BorderLineSegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** Paints the shared border line styles on any editor render context. */
export function paintGridBorderStroke(context: RenderContext, line: BorderLineSegment, stroke: RichTextBorderStroke): void {
  const horizontal = line.y1 === line.y2;
  context.save();
  context.setStrokeStyle(stroke.color);
  context.setLineWidth(stroke.width);
  context.setLineDash([...stroke.dash]);
  for (const offset of stroke.double ? [-2, 2] : [0]) {
    context.beginPath();
    context.moveTo(line.x1 + (horizontal ? 0 : offset), line.y1 + (horizontal ? offset : 0));
    context.lineTo(line.x2 + (horizontal ? 0 : offset), line.y2 + (horizontal ? offset : 0));
    context.stroke();
  }
  if (stroke.slanted) {
    context.setLineDash([]);
    const length = horizontal ? line.x2 - line.x1 : line.y2 - line.y1;
    context.beginPath();
    for (let distance = 0; distance < length; distance += 16) {
      const x = line.x1 + (horizontal ? distance : 0);
      const y = line.y1 + (horizontal ? 0 : distance);
      context.moveTo(x - 1, y + 1);
      context.lineTo(x + 1, y - 1);
    }
    context.stroke();
  }
  context.restore();
}
