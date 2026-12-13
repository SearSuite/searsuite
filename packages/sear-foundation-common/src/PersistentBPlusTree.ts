const CAPACITY = 32;
const MIN_SIZE = CAPACITY / 2;

interface Summary {
  readonly count: number;
  readonly weight: number;
  readonly extent: number;
}

interface Leaf<T> extends Summary {
  readonly values: readonly T[];
  readonly children?: undefined;
}

interface Branch<T> extends Summary {
  readonly children: readonly Node<T>[];
}

type Node<T> = Leaf<T> | Branch<T>;

/** An immutable sequence. Values and measurement functions must remain stable across versions. */
export class PersistentBPlusTree<T> {
  readonly #root: Node<T>;
  readonly #weight: (value: T) => number;
  readonly #extent: (value: T) => number;

  private constructor(root: Node<T>, weight: (value: T) => number, extent: (value: T) => number) {
    this.#root = root;
    this.#weight = weight;
    this.#extent = extent;
    Object.freeze(this);
  }

  /** Bulk load in order. Weights are finite and nonnegative. Extents may exceed the step to the next item. */
  public static from<T>(
    values: readonly T[],
    weight: (value: T) => number,
    extent: (value: T) => number = weight,
  ): PersistentBPlusTree<T> {
    let level: Node<T>[] = partition(values, (items) => leaf(items, weight, extent));
    while (level.length > 1) level = partition(level, branch);
    return new PersistentBPlusTree(level[0], weight, extent);
  }

  public get length(): number {
    return this.#root.count;
  }

  public get totalWeight(): number {
    return this.#root.weight;
  }

  /** Furthest end of any item, including overhang beyond the accumulated weight. */
  public get extent(): number {
    return this.#root.extent;
  }

  /** Resolve rank and prefix in a single descent. */
  public at(index: number): { readonly value: T; readonly offset: number } | undefined {
    if (!Number.isInteger(index) || index < 0 || index >= this.length) return undefined;
    let node = this.#root;
    let offset = 0;
    while (node.children) {
      for (const child of node.children) {
        if (index < child.count) {
          node = child;
          break;
        }
        index -= child.count;
        offset += child.weight;
      }
    }
    for (let i = 0; i < index; i++) offset += this.#weight(node.values[i]);
    return { value: node.values[index], offset };
  }

  /** Rank containing a weighted offset, clamped at both ends. Empty sequences return -1. */
  public findIndexAt(offset: number): number {
    if (offset < 0) return this.length ? 0 : -1;
    let node = this.#root;
    let index = 0;
    let start = 0;
    while (node.children) {
      const parent = node;
      for (const child of parent.children) {
        if (offset < start + child.weight) {
          node = child;
          break;
        }
        start += child.weight;
        index += child.count;
      }
      if (node === parent) return this.length - 1;
    }
    for (const value of node.values) {
      start += this.#weight(value);
      if (offset < start) return index;
      index++;
    }
    return this.length - 1;
  }

  /** Visit items intersecting a half-open weighted interval, pruning unrelated subtrees. */
  public forEachInRange(start: number, end: number, visit: (value: T, index: number, offset: number) => void): void {
    const walk = (node: Node<T>, index: number, offset: number): void => {
      if (offset >= end || offset + node.extent <= start) return;
      if (node.children) {
        for (const child of node.children) {
          walk(child, index, offset);
          index += child.count;
          offset += child.weight;
        }
      } else {
        for (const value of node.values) {
          if (offset < end && offset + this.#extent(value) > start) visit(value, index, offset);
          offset += this.#weight(value);
          index++;
        }
      }
    };
    if (start < end) walk(this.#root, 0, 0);
  }

  /** Iterates frozen leaf arrays in rank order, retaining the identity of shared leaves. */
  public *leaves(): IterableIterator<readonly T[]> {
    function* walk(node: Node<T>): IterableIterator<readonly T[]> {
      if (!node.children) yield node.values;
      else for (const child of node.children) yield* walk(child);
    }
    yield* walk(this.#root);
  }

  /** Invalid ranks and identity replacements preserve the original version. */
  public set(index: number, value: T): PersistentBPlusTree<T> {
    if (this.at(index)?.value === value) return this;
    return this.#edit(index, 1, [value]);
  }

  public insert(index: number, value: T): PersistentBPlusTree<T> {
    return this.#edit(index, 0, [value]);
  }

  public remove(index: number): PersistentBPlusTree<T> {
    return this.#edit(index, 1, []);
  }

  #edit(index: number, remove: number, insert: T[]): PersistentBPlusTree<T> {
    if (!Number.isInteger(index) || index < 0 || index + remove > this.length) return this;
    const roots = this.#rewrite(this.#root, index, remove, insert);
    let root = roots.length === 1 ? roots[0] : branch(roots);
    if (root.children?.length === 1) root = root.children[0];
    return new PersistentBPlusTree(root, this.#weight, this.#extent);
  }

  // Return one replacement node or a balanced pair on overflow. An underfull node
  // borrows from or merges with one sibling before its parent is published.
  #rewrite(node: Node<T>, index: number, remove: number, insert: T[]): Node<T>[] {
    if (!node.children) {
      const values = node.values.slice();
      values.splice(index, remove, ...insert);
      return partition(values, (items) => leaf(items, this.#weight, this.#extent));
    }
    const children = node.children.slice();
    let slot = 0;
    while (slot < children.length - 1 && index >= children[slot].count) {
      index -= children[slot++].count;
    }
    const replacements = this.#rewrite(children[slot], index, remove, insert);
    children.splice(slot, 1, ...replacements);
    const child = children[slot];
    if ((child.children ?? child.values).length < MIN_SIZE && children.length > 1) {
      const left = Math.max(0, slot - 1);
      const first = children[left];
      const second = children[left + 1];
      if (first.children && second.children) {
        children.splice(left, 2, ...partition([...first.children, ...second.children], branch));
      } else if (!first.children && !second.children) {
        const values = [...first.values, ...second.values];
        children.splice(left, 2, ...partition(values, (items) => leaf(items, this.#weight, this.#extent)));
      }
    }
    return partition(children, branch);
  }
}

function partition<T, R>(values: readonly T[], build: (items: T[]) => R): R[] {
  const groups = Math.max(1, Math.ceil(values.length / CAPACITY));
  const nodes: R[] = [];
  for (let i = 0; i < groups; i++) {
    const start = Math.floor((i * values.length) / groups);
    const end = Math.floor(((i + 1) * values.length) / groups);
    nodes.push(build(values.slice(start, end)));
  }
  return nodes;
}

function leaf<T>(values: T[], measure: (item: T) => number, extentOf: (item: T) => number): Leaf<T> {
  let weight = 0;
  let extent = 0;
  for (const value of values) {
    extent = Math.max(extent, weight + extentOf(value));
    weight += measure(value);
  }
  return { values: Object.freeze(values), count: values.length, weight, extent };
}

function branch<T>(children: Node<T>[]): Branch<T> {
  let count = 0;
  let weight = 0;
  let extent = 0;
  for (const child of children) {
    count += child.count;
    extent = Math.max(extent, weight + child.extent);
    weight += child.weight;
  }
  return { children, count, weight, extent };
}
