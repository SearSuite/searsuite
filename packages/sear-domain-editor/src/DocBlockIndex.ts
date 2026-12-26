import {
  createDocNodeIdFromPath,
  lockLayoutSnapshot,
  type DocNodeId,
  type LayoutLine,
  type RichTextBlockBox,
  type DocBlockHorizontalViewport,
} from '@searsuite/sear-domain-doc';
import { PersistentBPlusTree } from '@searsuite/sear-foundation-common';
import { type DocBlockLayout, type DocChildBlockLayout } from './DocLayoutCache';

/** A measured block carries local lines. Unmeasured blocks contribute only estimated geometry. */
export interface DocBlockMetrics {
  readonly id?: DocNodeId;
  readonly height: number;
  readonly width?: number;
  readonly flowHeight: number;
  readonly measurement?: {
    readonly index: number;
    readonly spacing: number;
    readonly lines: readonly LayoutLine[];
    readonly boxes?: readonly RichTextBlockBox[];
    readonly horizontalViewport?: DocBlockHorizontalViewport;
    /** Local geometry for independently actionable child blocks. */
    readonly handles?: readonly DocChildBlockLayout[];
    readonly viewGeometry?: Readonly<Record<string, unknown>>;
    readonly canRefreshPaint?: boolean;
    /** Line paths omit the document rank and are projected when building the navigation window. */
    readonly relativePaths?: boolean;
  };
}

/** Immutable document geometry. Absolute positions and path-derived ids belong to each version. */
export class DocBlockIndex {
  readonly #tree: PersistentBPlusTree<DocBlockMetrics>;
  readonly #projected = new Map<number, DocBlockLayout>();
  #ranks?: Map<DocNodeId, number>;

  private constructor(
    tree: PersistentBPlusTree<DocBlockMetrics>,
    /** Width used for ordinary block wrapping. */
    public readonly width: number,
    private readonly widerBlocks: ReadonlyMap<number, number>,
  ) {
    this.#tree = tree;
    Object.freeze(this);
  }

  public static from(values: readonly DocBlockMetrics[], width: number): DocBlockIndex {
    const widerBlocks = new Map<number, number>();
    const tree = PersistentBPlusTree.from(
      values.map((value) => {
        const blockWidth = value.width ?? width;
        if (blockWidth > width) widerBlocks.set(blockWidth, (widerBlocks.get(blockWidth) ?? 0) + 1);
        return lockMetrics(value);
      }),
      (value) => value.flowHeight,
      (value) => Math.max(value.flowHeight, value.height),
    );
    return new DocBlockIndex(tree, width, widerBlocks);
  }

  public get length(): number {
    return this.#tree.length;
  }
  public get height(): number {
    return this.#tree.totalWeight;
  }
  public get contentWidth(): number {
    let width = this.width;
    for (const blockWidth of this.widerBlocks.keys()) width = Math.max(width, blockWidth);
    return width;
  }

  public get extent(): number {
    return this.#tree.extent;
  }

  public findIndexAt(y: number): number {
    return this.#tree.findIndexAt(y);
  }

  public metrics(index: number): DocBlockMetrics | undefined {
    return this.#tree.at(index)?.value;
  }

  public set(index: number, value: DocBlockMetrics): DocBlockIndex {
    return new DocBlockIndex(
      this.#tree.set(index, lockMetrics(value)),
      this.width,
      this.#withBlockWidth(this.widerBlocks.size ? this.metrics(index)?.width : undefined, value.width),
    );
  }

  public insert(index: number, value: DocBlockMetrics): DocBlockIndex {
    return new DocBlockIndex(
      this.#tree.insert(index, lockMetrics(value)),
      this.width,
      this.#withBlockWidth(undefined, value.width),
    );
  }

  public remove(index: number): DocBlockIndex {
    const widths = this.widerBlocks.size ? this.#withBlockWidth(this.metrics(index)?.width) : this.widerBlocks;
    return new DocBlockIndex(this.#tree.remove(index), this.width, widths);
  }

  #withBlockWidth(before = this.width, after = this.width): ReadonlyMap<number, number> {
    if (before === after || Math.max(before, after) <= this.width) return this.widerBlocks;
    const next = new Map(this.widerBlocks);
    if (before > this.width) {
      const count = next.get(before) ?? 0;
      if (count > 1) next.set(before, count - 1);
      else next.delete(before);
    }
    if (after > this.width) next.set(after, (next.get(after) ?? 0) + 1);
    return next;
  }

  public getByIndex(index: number): DocBlockLayout | null {
    const known = this.#projected.get(index);
    if (known) return known;
    const item = this.#tree.at(index);
    return item ? this.#project(item.value, index, item.offset) : null;
  }

  public getByKey(id: DocNodeId): DocBlockLayout | null {
    if (!this.#ranks) {
      const ranks = new Map<DocNodeId, number>();
      this.#tree.forEachInRange(0, Infinity, (value, index) =>
        ranks.set(value.id ?? createDocNodeIdFromPath([index]), index),
      );
      this.#ranks = ranks;
    }
    const index = this.#ranks.get(id);
    return index === undefined ? null : this.getByIndex(index);
  }

  public getKeysByIndexes(indexes: readonly number[]): readonly DocNodeId[] {
    return indexes.flatMap((index) => {
      const block = this.getByIndex(index);
      return block ? [block.id] : [];
    });
  }

  public range(top: number, bottom: number): readonly DocBlockLayout[] {
    const blocks: DocBlockLayout[] = [];
    this.#tree.forEachInRange(top, bottom, (value, index, y) => {
      blocks.push(this.#projected.get(index) ?? this.#project(value, index, y));
    });
    return blocks;
  }

  #project(value: DocBlockMetrics, index: number, y: number): DocBlockLayout {
    const measured =
      value.measurement?.relativePaths || value.measurement?.index === index ? value.measurement : undefined;
    let x = Number.POSITIVE_INFINITY;
    if (measured) for (const line of measured.lines) x = Math.min(x, line.x);
    const viewport = measured?.horizontalViewport;
    const boxes = viewport && measured?.boxes
      ? measured.boxes.map((box) => Object.freeze({ ...box, x: box.x - viewport.offsetX }))
      : measured?.boxes;
    const block = Object.freeze({
      id: value.id ?? createDocNodeIdFromPath([index]),
      index,
      lineStart: 0,
      lineEnd: 0,
      rect: Object.freeze({ x: !viewport && Number.isFinite(x) ? x : 0, y, width: value.width ?? this.width, height: value.height }),
      flowHeight: value.flowHeight,
      ...(boxes ? { boxes: Object.freeze(boxes) } : {}),
      ...(viewport ? { horizontalViewport: viewport } : {}),
      ...(measured?.handles ? { handles: measured.handles } : {}),
      ...(measured?.viewGeometry ? { viewGeometry: measured.viewGeometry } : {}),
    });
    this.#projected.set(index, block);
    return block;
  }
}

function lockMetrics(value: DocBlockMetrics): DocBlockMetrics {
  const measured = value.measurement;
  if (measured) {
    lockLayoutSnapshot({
      lines: measured.lines.slice(),
      blocks: [{ rect: { y: 0 }, ...(measured.boxes ? { boxes: measured.boxes } : {}) }],
    });
    Object.freeze(measured.lines);
    if (measured.horizontalViewport) Object.freeze(measured.horizontalViewport);
    if (measured.viewGeometry) Object.freeze(measured.viewGeometry);
    Object.freeze(measured);
  }
  return Object.freeze(value);
}
