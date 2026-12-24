import { type DocRootBlockRange } from '@searsuite/sear-assembly-doc';
import { type DocBlockLayout, type DocLayoutCache } from '@searsuite/sear-domain-editor';

interface DragRun extends DocRootBlockRange {
  readonly top: number;
  readonly end: number;
  readonly packedTop: number;
}

/** Computes the packed group from measured document intervals without walking their individual blocks. */
export class DocBlockDragGeometry {
  public readonly height: number;
  readonly #layout: Pick<DocLayoutCache, 'getBlockByIndex' | 'getBlocksInVerticalRange'>;
  readonly #runs: readonly DragRun[];
  readonly #flowHeight: number;

  public constructor(layout: Pick<DocLayoutCache, 'getBlockByIndex' | 'getBlocksInVerticalRange'>, ranges: readonly DocRootBlockRange[]) {
    this.#layout = layout;
    let flowHeight = 0;
    let trailingSpace = 0;
    this.#runs = ranges.flatMap((range) => {
      const first = layout.getBlockByIndex(range.from);
      const last = layout.getBlockByIndex(range.to - 1);
      if (!first || !last) return [];
      const end = last.rect.y + last.flowHeight;
      const run = { ...range, top: first.rect.y, end, packedTop: flowHeight };
      flowHeight += end - run.top;
      trailingSpace = Math.max(0, last.flowHeight - last.rect.height);
      return [run];
    });
    this.#flowHeight = flowHeight;
    this.height = flowHeight - trailingSpace;
  }

  public packedTop(block: Pick<DocBlockLayout, 'index' | 'rect'>): number | undefined {
    const run = this.#runs.find(({ from, to }) => block.index >= from && block.index < to);
    return run && run.packedTop + block.rect.y - run.top;
  }

  public slotTop(boundary: number): number | undefined {
    const following = this.#layout.getBlockByIndex(boundary);
    const previous = following ? null : this.#layout.getBlockByIndex(boundary - 1);
    const y = following?.rect.y ?? (previous && previous.rect.y + previous.flowHeight);
    return y === null ? undefined : y - this.#removedHeight(boundary, y);
  }

  /** Moves the surrounding blocks around the gap reserved for a drop. */
  public displacement(block: Pick<DocBlockLayout, 'index' | 'rect'>, boundary: number | undefined): number {
    if (boundary === undefined) return 0;
    return (block.index >= boundary ? this.#flowHeight : 0) - this.#removedHeight(block.index, block.rect.y);
  }

  /** Finds only the lifted blocks intersecting the viewport in packed coordinates. */
  public visibleIndexes(top: number, bottom: number): readonly number[] {
    return this.#runs.flatMap((run) => {
      const start = Math.max(top, run.packedTop);
      const end = Math.min(bottom, run.packedTop + run.end - run.top);
      if (start >= end) return [];
      const offset = run.top - run.packedTop;
      return this.#layout.getBlocksInVerticalRange(start + offset, end + offset)
        .filter(({ index }) => index >= run.from && index < run.to)
        .map(({ index }) => index);
    });
  }

  #removedHeight(index: number, y: number): number {
    const run = this.#runs.find(({ to }) => index < to);
    return run ? run.packedTop + Math.max(0, y - run.top) : this.#flowHeight;
  }
}
