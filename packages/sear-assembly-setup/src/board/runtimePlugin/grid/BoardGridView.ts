import { type BoardViewFrame } from '@searsuite/sear-assembly-core';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Injectable } from '@searsuite/sear-foundation-di';
import { DotGridNode, FixBoxNode, type NodeProperties, type RenderNode } from '@searsuite/sear-render-node';
import { BoardView } from '../../BoardView';
import { resolveBoardGridGeometry } from './BoardGridGeometry';

/** Optional world-aligned dot grid painted behind the Board's resource nodes. */
@Injectable()
export class BoardGridView extends BoardView {
  public static readonly symbol = Symbol.for('BoardGridView');

  public constructor() {
    super(new PluginKey('BoardGridView'));
  }

  #previous?: { geometry: ReturnType<typeof resolveBoardGridGeometry>; nodes: RenderNode<NodeProperties>[] };

  public renderBackground(frame: BoardViewFrame): readonly RenderNode<NodeProperties>[] {
    const geometry = resolveBoardGridGeometry(frame);
    const { x, y, width, height, radius, spacing } = geometry;
    const old = this.#previous;
    if (old && old.geometry.width === width && old.geometry.height === height &&
      old.geometry.x === x && old.geometry.y === y && old.geometry.radius === radius &&
      old.geometry.spacing === spacing) return old.nodes;
    const nodes = [
      new FixBoxNode<NodeProperties>({ x: 0, y: 0, width, height }, {
        nodeKey: this.key.key + ':background', fill: '#ffffff', strokeInside: true, skipHit: true,
      }),
      new DotGridNode(this.key.key + ':dots', geometry, '#bfc2c6'),
    ];
    this.#previous = { geometry, nodes };
    return nodes;
  }
}
