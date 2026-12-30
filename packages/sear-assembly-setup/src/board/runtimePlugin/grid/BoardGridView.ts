import { type BoardViewFrame } from '@searsuite/sear-assembly-core';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Injectable } from '@searsuite/sear-foundation-di';
import { DotGridNode, RetainedRenderLayer, type NodeProperties, type RenderNode } from '@searsuite/sear-render-node';
import { BoardView } from '../../BoardView';
import { resolveBoardGridGeometry } from './BoardGridGeometry';

/** Optional world-aligned dot grid painted behind the Board's resource nodes. */
@Injectable()
export class BoardGridView extends BoardView {
  public static readonly symbol = Symbol.for('BoardGridView');
  readonly #background = new RetainedRenderLayer();

  public constructor() {
    super(new PluginKey('BoardGridView'));
  }

  public renderBackground(frame: BoardViewFrame): readonly RenderNode<NodeProperties>[] {
    const geometry = resolveBoardGridGeometry(frame);
    const { x, y, width, height, radius, spacing } = geometry;
    return this.#background.render(({ box, node }) => {
      box(this.key.key + ':background', 0, 0, width, height, '#ffffff');
      node(this.key.key + ':dots', [x, y, width, height, radius, spacing], (key) =>
        new DotGridNode(key, geometry, '#bfc2c6'));
    });
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#background.clear();
  }
}
