import type { PositionRectProps } from '@searsuite/sear-foundation-rect';
import type { RenderContext } from '@searsuite/sear-render-context';
import { applyClip } from './applyClip';
import type { ClipRegion } from './Node';
import type { NodeProperties } from './types';
import { VisualNode } from './VisualNode';

/** Ordered vertices in the local coordinate system of an icon. */
export type IconPath = readonly (readonly [number, number])[];

/** Appends a path shared by filled cell indicators and stroked interface icons. */
export function appendIconPath(context: RenderContext, path: IconPath, x: number, y: number, scale: number): void {
  for (let i = 0; i < path.length; i++) {
    const px = x + path[i][0] * scale;
    const py = y + path[i][1] * scale;
    if (i === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  }
}

/** Stroked vector icon described by local paths, independent of the drawing backend. */
export class IconNode extends VisualNode<NodeProperties> {
  readonly #scale: number;
  public readonly paths: readonly IconPath[];

  public constructor(rect: PositionRectProps, properties: NodeProperties & { readonly paths: readonly IconPath[]; readonly scale?: number }) {
    super(rect, { ...properties, skipHit: true });
    this.paths = properties.paths;
    this.#scale = properties.scale ?? 1;
  }

  public drawScene(context: RenderContext, clip?: ClipRegion): void {
    context.save();
    try {
      applyClip(context, clip);
      context.setStrokeStyle(this.stroke);
      context.setLineWidth(this.properties.strokeWidth ?? 1);
      context.beginPath();
      for (const path of this.paths) {
        appendIconPath(context, path, this.x, this.y, this.#scale);
        const last = path[path.length - 1];
        if (path.length > 2 && path[0][0] === last[0] && path[0][1] === last[1]) context.closePath();
      }
      context.stroke();
    } finally {
      context.restore();
    }
  }
}
