import {
  createDocNodeIdFromPath,
  lockLayoutSnapshot,
  type DocNodeId,
  type LayoutLine,
  type RichTextBlockBox,
} from '@searsuite/sear-domain-doc';
import { PersistentBPlusTree } from '@searsuite/sear-foundation-common';
import { type DocBlockLayout } from './DocLayoutCache';

/** A measured block carries local lines. Unmeasured blocks contribute only estimated geometry. */
export interface DocBlockMetrics {
  readonly id?: DocNodeId;
  readonly height: number;
  readonly flowHeight: number;
  readonly measurement?: {
    readonly index: number;
    readonly spacing: number;
    readonly lines: readonly LayoutLine[];
    readonly boxes?: readonly RichTextBlockBox[];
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

  private constructor(tree: PersistentBPlusTree<DocBlockMetrics>, public readonly width: number) {
    this.#tree = tree;
    Object.freeze(this);
  }

  public static from(values: readonly DocBlockMetrics[], width: number): DocBlockIndex {
    const tree = PersistentBPlusTree.from(
      values.map(lockMetrics),
      (value) => value.flowHeight,
      (value) => Math.max(value.flowHeight, value.height),
    );
    return new DocBlockIndex(tree, width);
  }

  public get length(): number {
    return this.#tree.length;
  }
  public get height(): number {
    return this.#tree.totalWeight;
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
    return new DocBlockIndex(this.#tree.set(index, lockMetrics(value)), this.width);
  }

  public insert(index: number, value: DocBlockMetrics): DocBlockIndex {
    return new DocBlockIndex(this.#tree.insert(index, lockMetrics(value)), this.width);
  }

  public remove(index: number): DocBlockIndex {
    return new DocBlockIndex(this.#tree.remove(index), this.width);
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
    const measured = value.measurement?.relativePaths || value.measurement?.index === index ? value.measurement : undefined;
    let x = Number.POSITIVE_INFINITY;
    if (measured) for (const line of measured.lines) x = Math.min(x, line.x);
    const block = Object.freeze({
      id: value.id ?? createDocNodeIdFromPath([index]),
      index,
      lineStart: 0,
      lineEnd: 0,
      rect: Object.freeze({ x: Number.isFinite(x) ? x : 0, y, width: this.width, height: value.height }),
      flowHeight: value.flowHeight,
      ...(measured?.boxes ? { boxes: measured.boxes } : {}),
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
    Object.freeze(measured);
  }
  return Object.freeze(value);
}
