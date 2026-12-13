import { type DocNodeId } from '@searsuite/sear-domain-doc';
import { type DocBlockLayout, type DocLayoutCache, type DocLayoutRect } from './DocLayoutCache';

export type DocBlockLayoutDiffStatus = 'unchanged' | 'shifted' | 'changed' | 'added' | 'removed';

export interface DocBlockLayoutDiffOptions {
  /** Structural edits invalidate all retained blocks, including those with matching geometry. */
  readonly fullReflow?: boolean;
  /** Reflow blocks whose render output changed even if their measured layout shape did not. */
  readonly reflowBlockIds?: ReadonlySet<DocNodeId>;
  /** Repaint blocks whose render output changed without invalidating layout cache. */
  readonly repaintBlockIds?: ReadonlySet<DocNodeId>;
}

export interface DocBlockLayoutDiffEntry {
  readonly id: DocNodeId;
  readonly index: number;
  readonly status: DocBlockLayoutDiffStatus;
  readonly previous: DocBlockLayout | null;
  readonly current: DocBlockLayout | null;
  readonly deltaY: number;
}

export interface DocBlockRasterReuse {
  readonly id: DocNodeId;
  readonly index: number;
  readonly source: DocLayoutRect;
  readonly destination: DocLayoutRect;
}

/** Compares two block-layout snapshots and exposes render-neutral reuse facts. */
export class DocBlockLayoutDiff {
  readonly #entriesById = new Map<DocNodeId, DocBlockLayoutDiffEntry>();

  #entries: readonly DocBlockLayoutDiffEntry[] | undefined;
  #source?: { previous: DocLayoutCache | null; current: DocLayoutCache; options: DocBlockLayoutDiffOptions };
  #viewport = false;

  public constructor(entries: readonly DocBlockLayoutDiffEntry[]) {
    this.#entries = entries;
    entries.forEach((entry) => {
      Object.freeze(entry);
      this.#entriesById.set(entry.id, entry);
    });
    Object.freeze(entries);
    Object.freeze(this);
  }

  /** Scrolling changes which lines are materialized without moving or editing any block. */
  public static forViewport(previous: DocLayoutCache, current: DocLayoutCache): DocBlockLayoutDiff {
    const diff = new DocBlockLayoutDiff([]);
    diff.#source = { previous, current, options: {} };
    diff.#viewport = true;
    diff.#entries = undefined;
    return diff;
  }

  /** Expand whole-document entries only for an explicit reader. */
  public get entries(): readonly DocBlockLayoutDiffEntry[] {
    if (this.#entries) return this.#entries;
    const { previous, current } = this.#source!;
    const entries = current.blocks.map((block) => this.getEntry(block.id)!);
    if (previous && !this.#viewport) {
      for (const block of previous.blocks) {
        if (!current.getBlockById(block.id)) entries.push(this.getEntry(block.id)!);
      }
    }
    this.#entries = Object.freeze(entries);
    return this.#entries;
  }

  public static compare(
    previous: DocLayoutCache | null,
    current: DocLayoutCache,
    options: DocBlockLayoutDiffOptions = {},
  ): DocBlockLayoutDiff {
    if (current.blockIndex) {
      const diff = new DocBlockLayoutDiff([]);
      diff.#entries = undefined;
      diff.#source = {
        previous,
        current,
        options: {
          ...options,
          ...(options.reflowBlockIds ? { reflowBlockIds: new Set(options.reflowBlockIds) } : {}),
          ...(options.repaintBlockIds ? { repaintBlockIds: new Set(options.repaintBlockIds) } : {}),
        },
      };
      return diff;
    }
    const entries = current.blocks.map((block) =>
      compareBlock(previous?.getBlockById(block.id) ?? null, block, options),
    );
    for (const before of previous?.blocks ?? []) {
      if (!current.getBlockById(before.id)) entries.push(removedEntry(before));
    }
    return new DocBlockLayoutDiff(entries);
  }

  /** Limit render planning to materialized ranks. A full reflow never copies retained pixels. */
  public forBlocks(blocks: readonly DocBlockLayout[]): DocBlockLayoutDiff {
    if (!this.#source) return this;
    if (this.#viewport) return new DocBlockLayoutDiff([]);
    const { previous, options } = this.#source;
    return new DocBlockLayoutDiff(
      blocks.map((block) => {
        const before = previous?.getBlockByIndex(block.index);
        return compareBlock(before?.id === block.id ? before : null, block, options);
      }),
    );
  }

  public getEntry(id: DocNodeId): DocBlockLayoutDiffEntry | null {
    const known = this.#entriesById.get(id);
    if (known || !this.#source) return known ?? null;
    const { previous, current, options } = this.#source;
    const block = current.getBlockById(id);
    const before = previous?.getBlockById(id) ?? null;
    if (!block && !before) return null;
    const entry = block ? compareBlock(before, block, options) : removedEntry(before!);
    const result = Object.freeze(this.#viewport ? { ...entry, status: 'unchanged' as const } : entry);
    this.#entriesById.set(id, result);
    return result;
  }

  public getChangedEntries(): readonly DocBlockLayoutDiffEntry[] {
    return this.#viewport ? [] : this.entries.filter(isChangedEntry);
  }

  public getShiftedEntries(): readonly DocBlockLayoutDiffEntry[] {
    return this.#viewport ? [] : this.entries.filter((entry) => entry.status === 'shifted');
  }

  public getReusableRasterCopies(): readonly DocBlockRasterReuse[] {
    return this.entries.filter(isRasterReusableEntry).map((entry) => ({
      id: entry.id,
      index: entry.index,
      source: entry.previous.rect,
      destination: entry.current.rect,
    }));
  }

  public hasChanges(): boolean {
    return !this.#viewport && this.entries.some((entry) => entry.status !== 'unchanged');
  }
}

function removedEntry(previous: DocBlockLayout): DocBlockLayoutDiffEntry {
  return { id: previous.id, index: previous.index, status: 'removed', previous, current: null, deltaY: 0 };
}

function compareBlock(
  previous: DocBlockLayout | null,
  current: DocBlockLayout,
  options: DocBlockLayoutDiffOptions,
): DocBlockLayoutDiffEntry {
  if (!previous) {
    return {
      id: current.id,
      index: current.index,
      status: 'added',
      previous: null,
      current,
      deltaY: 0,
    };
  }

  const deltaY = current.rect.y - previous.rect.y;
  const layoutReusable = hasReusableLayoutShape(previous, current);
  const renderChanged =
    options.fullReflow || options.reflowBlockIds?.has(current.id) || options.repaintBlockIds?.has(current.id);
  const status: DocBlockLayoutDiffStatus =
    !layoutReusable || renderChanged ? 'changed' : deltaY === 0 ? 'unchanged' : 'shifted';
  return {
    id: current.id,
    index: current.index,
    status,
    previous,
    current,
    deltaY,
  };
}

function hasReusableLayoutShape(previous: DocBlockLayout, current: DocBlockLayout): boolean {
  return (
    previous.index === current.index &&
    previous.lineEnd - previous.lineStart === current.lineEnd - current.lineStart &&
    previous.rect.x === current.rect.x &&
    previous.rect.width === current.rect.width &&
    previous.rect.height === current.rect.height &&
    previous.flowHeight === current.flowHeight
  );
}

function isChangedEntry(entry: DocBlockLayoutDiffEntry): boolean {
  return entry.status === 'changed' || entry.status === 'added' || entry.status === 'removed';
}

function isRasterReusableEntry(
  entry: DocBlockLayoutDiffEntry,
): entry is DocBlockLayoutDiffEntry & { previous: DocBlockLayout; current: DocBlockLayout } {
  return (
    (entry.status === 'unchanged' || entry.status === 'shifted') && entry.previous !== null && entry.current !== null
  );
}
