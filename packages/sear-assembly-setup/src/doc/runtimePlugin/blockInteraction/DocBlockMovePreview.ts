import { defineDocQuery, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { type DocRootBlockRange } from '@searsuite/sear-assembly-doc';
import { type DocBlockLayout, type DocLayoutCache } from '@searsuite/sear-domain-editor';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type CoordinatePoint } from '@searsuite/sear-render-context';
import { axisDragEdgeScrollDelta } from '@searsuite/sear-render';
import { type DocBlockGesturePoint } from './DocBlockGestureCommands';

const noOffset: Readonly<CoordinatePoint> = Object.freeze({ x: 0, y: 0 });

export function isDocBlockPointerInsideViewport({ point: { x, y }, width, height }: DocBlockGesturePoint): boolean {
  return width > 0 && height > 0 && x >= 0 && x <= width && y >= 0 && y <= height;
}

/** Reuses the editor's axis-drag edge band and scroll increment in view units. */
export function docBlockDragEdgeScrollDelta(pointer: DocBlockGesturePoint): number {
  return isDocBlockPointerInsideViewport(pointer) ? axisDragEdgeScrollDelta(pointer.point.y, 0, pointer.height) : 0;
}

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

/** Positions sampled from the drag and its neighboring block transitions. */
export interface DocBlockMovePreview {
  readonly sourceIndex: number;
  readonly lifted: Readonly<Record<number, true>>;
  readonly backdrop?: PositionRectProps;
  readonly slot?: PositionRectProps;
  readonly animating: boolean;
  readonly offsets: Readonly<Record<number, Readonly<CoordinatePoint>>>;
}

export interface BlockTransition {
  readonly from: Readonly<CoordinatePoint>;
  readonly to: Readonly<CoordinatePoint>;
}

/** Samples a short ease-out without overshooting the destination or shifting the drop boundary. */
export class DocBlockMoveMotion {
  readonly #start: number;
  readonly #duration: number;
  readonly #transitions: ReadonlyMap<number, BlockTransition>;
  readonly #end: number;

  public constructor(
    start: number,
    duration: number,
    transitions: ReadonlyMap<number, BlockTransition>,
  ) {
    this.#transitions = transitions;
    this.#start = start;
    this.#duration = duration;
    this.#end = start + duration;
  }

  public isAnimating(now: number): boolean { return this.#transitions.size > 0 && now < this.#end; }

  public sample(index: number, now: number, fallback: Readonly<CoordinatePoint> = noOffset): Readonly<CoordinatePoint> {
    const transition = this.#transitions.get(index);
    if (!transition || !this.isAnimating(now)) return transition?.to ?? fallback;
    const remaining = (1 - Math.max(0, (now - this.#start) / this.#duration)) ** 3;
    const { from, to } = transition;
    return { x: to.x + (from.x - to.x) * remaining, y: to.y + (from.y - to.y) * remaining };
  }
}

/** Reads the animated paint offset while preserving the committed node rank. */
export function docBlockMoveOffset(preview: DocBlockMovePreview | undefined, index: number): Readonly<CoordinatePoint> {
  return preview?.offsets[index] ?? noOffset;
}

/** Detached geometry for the currently projected block order. */
export const readDocBlockMovePreview = defineDocQuery<void, DocBlockMovePreview | null>('doc.block.movePreview.read');

/** Keeps the lifted block materialized while the original position is outside the viewport. */
export const readDocDraggedBlockIndexes = defineDocQuery<void, readonly number[]>('doc.block.draggedIndexes.read');

/** Reads the local projection when the block-gesture view is installed. */
export function readDocBlockMoveProjection(queries: DocQueryRegistry): DocBlockMovePreview | undefined {
  return queries.has(readDocBlockMovePreview) ? queries.run(readDocBlockMovePreview, undefined) ?? undefined : undefined;
}
