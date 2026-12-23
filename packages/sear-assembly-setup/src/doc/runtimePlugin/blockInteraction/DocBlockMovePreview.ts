import { defineDocQuery, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { type DocBlockLayout, type DocLayoutCache } from '@searsuite/sear-domain-editor';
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

interface DocBlockMoveTarget {
  readonly sourceIndex: number;
  readonly boundary: number;
  readonly sourceOffset: number;
  readonly flowHeight: number;
}

/** Paint offsets derived from the committed layout, retaining each block's document index. */
export function projectDocBlockMove(
  layout: Pick<DocLayoutCache, 'getBlockByIndex'>,
  source: Pick<DocBlockLayout, 'index' | 'rect' | 'flowHeight'>,
  boundary: number,
): DocBlockMoveTarget | undefined {
  if (boundary === source.index || boundary === source.index + 1) return;
  const following = layout.getBlockByIndex(boundary);
  const preceding = following ? null : layout.getBlockByIndex(boundary - 1);
  const boundaryY = following?.rect.y ?? (preceding && preceding.rect.y + preceding.flowHeight);
  if (boundaryY === null) return;
  const movingDown = boundary > source.index;
  return {
    sourceIndex: source.index,
    boundary,
    sourceOffset: boundaryY - source.rect.y - (movingDown ? source.flowHeight : 0),
    flowHeight: source.flowHeight,
  };
}

/** Resolves how far a block moves in the projected order, in document units. */
export function docBlockTargetOffset(preview: DocBlockMoveTarget | undefined, index: number): number {
  if (!preview) return 0;
  if (index === preview.sourceIndex) return preview.sourceOffset;
  if (index >= preview.boundary && index < preview.sourceIndex) return preview.flowHeight;
  if (index > preview.sourceIndex && index < preview.boundary) return -preview.flowHeight;
  return 0;
}

/** Positions sampled from the drag and its neighboring block transitions. */
export interface DocBlockMovePreview {
  readonly sourceIndex: number;
  readonly slotOffset?: number;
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
export const readDocDraggedBlockIndex = defineDocQuery<void, number | null>('doc.block.draggedIndex.read');

/** Reads the local projection when the block-gesture view is installed. */
export function readDocBlockMoveProjection(queries: DocQueryRegistry): DocBlockMovePreview | undefined {
  return queries.has(readDocBlockMovePreview) ? queries.run(readDocBlockMovePreview, undefined) ?? undefined : undefined;
}
