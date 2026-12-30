import { SearError } from '@searsuite/sear-foundation-error';
import { FixBoxNode } from './FixBoxNode';
import type { RenderNode } from './RenderNode';
import type { NodeProperties, RenderNodeKey } from './types';

type Shape = RenderNode<NodeProperties>;
type Inputs = readonly (string | number | boolean)[];
interface VisibleNode {
  readonly inputs: Inputs;
  readonly node: Shape;
}

/** Collects passive render nodes in paint order for one visible layer. */
export interface RenderLayerBuilder {
  /** Build a node only when its key enters the layer or its visual inputs change. */
  node(key: RenderNodeKey, inputs: Inputs, create: (key: RenderNodeKey) => Shape): void;
  /** Contribute a solid box without a hit target or a stroke. */
  box(key: RenderNodeKey, x: number, y: number, width: number, height: number, fill: string): void;
}

/** Keeps only the current visible slice. An attached node's disposal belongs to its scene graph. */
export class RetainedRenderLayer {
  #visible = new Map<RenderNodeKey, VisibleNode>();
  #ordered: readonly Shape[] = Object.freeze([]);

  /** Reconcile by key before constructing nodes. A failed projection keeps the previous frame intact. */
  public render(project: (layer: RenderLayerBuilder) => void): readonly Shape[] {
    const next = new Map<RenderNodeKey, VisibleNode>();
    const ordered: Shape[] = [];
    let open = true;
    const node: RenderLayerBuilder['node'] = (key, inputs, create) => {
      if (!open) throw new SearError('Render layer projection is closed.', { key });
      if (next.has(key)) throw new SearError('Duplicate render layer node key.', { key });
      const previous = this.#visible.get(key);
      const entry = previous && inputs.length === previous.inputs.length &&
        inputs.every((value, index) => value === previous.inputs[index])
        ? previous
        : { inputs: [...inputs], node: create(key) };
      if (entry.node.nodeKey !== key)
        throw new SearError('Render layer node key mismatch.', { key, received: entry.node.nodeKey });
      next.set(key, entry);
      ordered.push(entry.node);
    };
    try {
      project({
        node,
        box(key, x, y, width, height, fill) {
          if (width <= 0 || height <= 0) return;
          node(key, [x, y, width, height, fill], (nodeKey) => new FixBoxNode<NodeProperties>(
            { x, y, width, height }, { nodeKey, fill, strokeInside: true, skipHit: true },
          ));
        },
      });
    } finally {
      open = false;
    }
    this.#visible = next;
    if (ordered.length !== this.#ordered.length || ordered.some((item, index) => item !== this.#ordered[index]))
      this.#ordered = Object.freeze(ordered);
    return this.#ordered;
  }

  /** Drop all references when the owning view unmounts. */
  public clear(): void {
    this.#visible.clear();
    this.#ordered = Object.freeze([]);
  }
}
