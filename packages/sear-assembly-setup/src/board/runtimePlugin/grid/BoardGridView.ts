import { type BoardViewFrame } from '@searsuite/sear-assembly-core';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Injectable } from '@searsuite/sear-foundation-di';
import { appendCirclePath, type RenderContext } from '@searsuite/sear-render-context';
import { BoardView } from '../../BoardView';
import { resolveBoardGridGeometry } from './BoardGridGeometry';

/** Optional world-aligned dot grid painted behind the Board's resource nodes. */
@Injectable()
export class BoardGridView extends BoardView {
  public static readonly symbol = Symbol.for('BoardGridView');

  public constructor() {
    super(new PluginKey('BoardGridView'));
  }

  public paintBackground(context: RenderContext, frame: BoardViewFrame): void {
    const { width, height, radius, spacing, x, y } = resolveBoardGridGeometry(frame);
    context.beginPath();
    context.rect(0, 0, width, height);
    context.setFillStyle('#ffffff');
    context.fill();
    context.setFillStyle('#bfc2c6');
    // One bounded path per row keeps retained targets efficient without allocating a node per dot.
    for (let dotY = y; dotY <= height + radius; dotY += spacing) {
      context.beginPath();
      for (let dotX = x; dotX <= width + radius; dotX += spacing) appendCirclePath(context, dotX, dotY, radius);
      context.fill();
    }
  }
}
