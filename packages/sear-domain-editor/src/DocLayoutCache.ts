import { computeLineBounds, hasReusableContentLayout } from './DocLayoutGeometry';
import {
  type DocNodeId,
  type LayoutLine,
  type LayoutSnapshot,
  lockLayoutSnapshot,
  resolveDocNodeId,
  type RichDocNode,
  type RichTextBlockBox,
  type DocBlockHorizontalViewport,
} from '@searsuite/sear-domain-doc';
import { DocBlockIndex } from './DocBlockIndex';
import { ArrayIndexedSnapshot } from './ArrayIndexedSnapshot';
import { type IndexedSnapshot } from './IndexedSnapshot';

/** Rectangle contract used by document layout planning without binding to a render target. */
export interface DocLayoutRect {
  /** Left edge in document coordinates. */
  readonly x: number;
  /** Top edge in document coordinates. */
  readonly y: number;
  /** Width in document units. */
  readonly width: number;
  /** Height in document units. */
  readonly height: number;
}

/** Geometry of a descendant contributing its own block actions inside a virtual root. */
export interface DocChildBlockLayout extends DocLayoutRect {
  /** One-based local nesting level, measured by the owning container. */
  readonly level?: number;
  /** Local text inset used to project another nesting level. */
  readonly indent?: number;
  /** Space between adjacent children in the containing flow. */
  readonly spacing?: number;
  readonly id: DocNodeId;
  readonly path: readonly number[];
  readonly centerY: number;
}

/** Cached layout metadata for one top-level document block. */
export interface DocBlockLayout {
  /** Semantic children measured in root-local coordinates. */
  readonly handles?: readonly DocChildBlockLayout[];
  /** Local horizontal viewport of a block whose content exceeds its display width. */
  readonly horizontalViewport?: DocBlockHorizontalViewport;
  /** Immutable, block-local geometry contributed by the presentation owner. */
  readonly viewGeometry?: Readonly<Record<string, unknown>>;
  /** Block-local decoration boxes contributed by optional compound-block views. */
  readonly boxes?: readonly RichTextBlockBox[];
  /** Stable block identity used by retained render nodes. */
  readonly id: DocNodeId;
  /** Zero-based top-level document block index. */
  readonly index: number;
  /** Inclusive index of the first layout line belonging to this block. */
  readonly lineStart: number;
  /** Exclusive index after the last layout line belonging to this block. */
  readonly lineEnd: number;
  /** Document-space rectangle occupied by this block. */
  readonly rect: DocLayoutRect;
  /** Flow height from this block top to the next block top, or visual height for the last block. */
  readonly flowHeight: number;
}

/** Immutable snapshot of block-level document layout used by viewport and SceneGraph projection. */
export class DocLayoutCache {
  readonly #indexedLayout: IndexedSnapshot<LayoutSnapshot, DocBlockLayout, DocNodeId> | DocBlockIndex;

  readonly #snapshot: LayoutSnapshot;
  readonly #viewportBlocks = new Map<number, DocBlockLayout>();
  #blocks?: readonly DocBlockLayout[];

  /** Creates a layout cache from already computed block records. */
  public constructor(
    /** Layout snapshot used to derive this cache. */
    snapshot: LayoutSnapshot,
    /** Top-level block layout records ordered by document position, a custom index, or unchanged geometry for a new viewport. */
    blocksOrIndex:
      | readonly DocBlockLayout[]
      | IndexedSnapshot<LayoutSnapshot, DocBlockLayout, DocNodeId>
      | DocBlockIndex
      | DocLayoutCache,
  ) {
    if (blocksOrIndex instanceof DocLayoutCache || blocksOrIndex instanceof DocBlockIndex) {
      // Keep a single geometry index across scrolls. Line offsets belong to this snapshot only.
      this.#indexedLayout = blocksOrIndex instanceof DocBlockIndex ? blocksOrIndex : blocksOrIndex.#indexedLayout;
      for (const [index, range] of groupLinesByBlock(snapshot.lines)) {
        const base = this.#indexedLayout.getByIndex(index);
        if (base)
          this.#viewportBlocks.set(
            index,
            Object.freeze({ ...base, lineStart: range.lineStart, lineEnd: range.lineEnd }),
          );
      }
      this.#snapshot = lockLayoutSnapshot({ lines: snapshot.lines, blocks: [...this.#viewportBlocks.values()] });
      Object.freeze(this);
      return;
    }
    this.#indexedLayout = createIndexedLayout(snapshot, blocksOrIndex);
    this.#snapshot = lockLayoutSnapshot(this.#indexedLayout.snapshot);
    this.#blocks = this.#indexedLayout.items;
    this.#indexedLayout.items.forEach((block) => {
      Object.freeze(block.rect);
      if (block.boxes) {
        block.boxes.forEach(Object.freeze);
        Object.freeze(block.boxes);
      }
      Object.freeze(block);
    });
    Object.freeze(this.#indexedLayout.items);
    Object.freeze(this);
  }

  /** Layout snapshot used to derive this cache. */
  public get snapshot(): LayoutSnapshot {
    return this.#snapshot;
  }

  /** Top-level block layout records ordered by document position. */
  public get blocks(): readonly DocBlockLayout[] {
    // Only callers explicitly requesting the entire document pay for the ordered projection.
    if (!this.#blocks) {
      const items =
        this.#indexedLayout instanceof DocBlockIndex
          ? this.#indexedLayout.range(0, Infinity)
          : this.#indexedLayout.items;
      this.#blocks = Object.freeze(items.map((block) => this.#projectBlock(block)));
    }
    return this.#blocks;
  }

  /** Geometry shared by virtual snapshots. Array-backed snapshots retain their existing lookup contract. */
  public get blockIndex(): DocBlockIndex | undefined {
    return this.#indexedLayout instanceof DocBlockIndex ? this.#indexedLayout : undefined;
  }

  #projectBlock(block: DocBlockLayout): DocBlockLayout {
    if (!(this.#indexedLayout instanceof DocBlockIndex) && this.#snapshot === this.#indexedLayout.snapshot)
      return block;
    const visible = this.#viewportBlocks.get(block.index);
    if (visible) return visible;
    if (block.lineEnd === 0) return block;
    const hidden = Object.freeze({ ...block, lineStart: 0, lineEnd: 0 });
    this.#viewportBlocks.set(block.index, hidden);
    return hidden;
  }

  /** Builds a block layout cache from a rich document and its layout snapshot. */
  public static fromSnapshot(
    document: readonly RichDocNode[],
    snapshot: LayoutSnapshot,
    previousCache: DocLayoutCache | null = null,
  ): DocLayoutCache {
    const groups = groupLinesByBlock(snapshot.lines);
    const blockRecords = document.map((block, blockIndex) => {
      const lineRange = groups.get(blockIndex) ?? {
        lineStart: 0,
        lineEnd: 0,
        lines: [] as LayoutLine[],
      };
      const visualRect = computeLineBounds(lineRange.lines);
      return {
        id: resolveDocNodeId(block, [blockIndex]),
        index: blockIndex,
        lineStart: lineRange.lineStart,
        lineEnd: lineRange.lineEnd,
        rect: visualRect,
        flowHeight: visualRect.height,
      };
    });

    const blocks = blockRecords.map((block, index) => {
      const next = blockRecords[index + 1];
      const flowHeight = next ? Math.max(0, next.rect.y - block.rect.y) : block.rect.height;
      return reusePreviousBlock(previousCache, { ...block, flowHeight });
    });

    return new DocLayoutCache(snapshot, blocks);
  }

  /** Returns the cached layout record for a top-level block index. */
  public getBlockByIndex(index: number): DocBlockLayout | null {
    const block = this.#indexedLayout.getByIndex(index);
    return block && this.#projectBlock(block);
  }

  /** Returns the cached layout record for a document block id. */
  public getBlockById(id: DocNodeId): DocBlockLayout | null {
    const block = this.#indexedLayout.getByKey(id);
    return block && this.#projectBlock(block);
  }

  /** Returns block ids for the supplied top-level block indexes. */
  public getBlockIdsByIndexes(indexes: readonly number[]): readonly DocNodeId[] {
    return this.#indexedLayout.getKeysByIndexes(indexes);
  }

  /** Returns all cached block records intersecting the supplied vertical range. */
  public getBlocksInVerticalRange(top: number, bottom: number): readonly DocBlockLayout[] {
    const items = this.blockIndex
      ? this.blockIndex.range(top, bottom).map((block) => this.#projectBlock(block))
      : this.blocks;
    return items.filter((block) => block.rect.y < bottom && block.rect.y + block.rect.height > top);
  }

  /** Returns whether one block's flow height changed compared with another cache. */
  public hasFlowHeightChanged(previous: DocLayoutCache, blockId: DocNodeId): boolean {
    const current = this.getBlockById(blockId);
    const before = previous.getBlockById(blockId);
    return !!current && !!before && current.flowHeight !== before.flowHeight;
  }

  /** Returns whether one block's height-sensitive flow layout changed. */
  public hasBlockFlowLayoutChanged(previous: DocLayoutCache, blockId: DocNodeId): boolean {
    const current = this.getBlockById(blockId);
    const before = previous.getBlockById(blockId);
    if (!current || !before) return false;
    return (
      current.flowHeight !== before.flowHeight ||
      current.rect.height !== before.rect.height ||
      current.lineEnd - current.lineStart !== before.lineEnd - before.lineStart
    );
  }

  /**
   * Returns block indexes whose internal content layout can be reused from a previous cache.
   *
   * A downstream flow shift changes absolute `rect.y`, so the whole block record
   * cannot be reused. The renderer can still reuse the block's measured content
   * shape when line count, visual size and flow height are unchanged.
   */
  public getContentLayoutReusableBlockIndexes(previous: DocLayoutCache): readonly number[] {
    return this.blocks
      .filter((block) => {
        const before = previous.getBlockById(block.id);
        return before ? hasReusableContentLayout(before, block) : false;
      })
      .map((block) => block.index);
  }
}

function createIndexedLayout(
  snapshot: LayoutSnapshot,
  blocksOrIndex: readonly DocBlockLayout[] | IndexedSnapshot<LayoutSnapshot, DocBlockLayout, DocNodeId>,
): IndexedSnapshot<LayoutSnapshot, DocBlockLayout, DocNodeId> {
  if (!isBlockArray(blocksOrIndex)) return blocksOrIndex;
  return new ArrayIndexedSnapshot<LayoutSnapshot, DocBlockLayout, DocNodeId>(
    snapshot,
    blocksOrIndex,
    (block) => block.id,
    (block) => block.index,
  );
}

function isBlockArray(
  value: readonly DocBlockLayout[] | IndexedSnapshot<LayoutSnapshot, DocBlockLayout, DocNodeId>,
): value is readonly DocBlockLayout[] {
  return Array.isArray(value);
}

function reusePreviousBlock(previousCache: DocLayoutCache | null, block: DocBlockLayout): DocBlockLayout {
  const previous = previousCache?.getBlockById(block.id);
  return previous && isSameBlockLayout(previous, block) ? previous : block;
}

function isSameBlockLayout(blockA: DocBlockLayout, blockB: DocBlockLayout): boolean {
  return (
    blockA.index === blockB.index &&
    blockA.lineStart === blockB.lineStart &&
    blockA.lineEnd === blockB.lineEnd &&
    blockA.flowHeight === blockB.flowHeight &&
    isSameRect(blockA.rect, blockB.rect)
  );
}

function isSameRect(rectA: DocLayoutRect, rectB: DocLayoutRect): boolean {
  return rectA.x === rectB.x && rectA.y === rectB.y && rectA.width === rectB.width && rectA.height === rectB.height;
}



interface BlockLineGroup {
  readonly lineStart: number;
  readonly lineEnd: number;
  readonly lines: readonly LayoutLine[];
}

function groupLinesByBlock(lines: readonly LayoutLine[]): Map<number, BlockLineGroup> {
  const mutableGroups = new Map<number, { lineStart: number; lineEnd: number; lines: LayoutLine[] }>();
  lines.forEach((line, lineIndex) => {
    const blockIndex = line.textNodePath[0];
    if (!Number.isInteger(blockIndex) || blockIndex < 0) return;
    const group = mutableGroups.get(blockIndex);
    if (group) {
      group.lineEnd = lineIndex + 1;
      group.lines.push(line);
      return;
    }
    mutableGroups.set(blockIndex, {
      lineStart: lineIndex,
      lineEnd: lineIndex + 1,
      lines: [line],
    });
  });
  return mutableGroups;
}
