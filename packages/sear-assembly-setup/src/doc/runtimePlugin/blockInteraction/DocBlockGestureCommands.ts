import { defineDocCommand, defineDocQuery } from '@searsuite/sear-assembly-commands';
import { type DocRootBlockRange } from '@searsuite/sear-assembly-doc';
import { type DocNodeId } from '@searsuite/sear-domain-doc';
import { type CoordinatePoint } from '@searsuite/sear-render-context';

/** Selected root intervals eligible for the same node-contributed move command. */
export interface DocBlockDragSource {
  /** Nested owner of a pre-move sibling range. */
  readonly path?: readonly number[];
  readonly index: number;
  readonly id: DocNodeId;
  readonly ranges: readonly DocRootBlockRange[];
  readonly moveCommandId: string;
}

/** Reads the group available to the sorting gesture at this block. */
export const ReadDocBlockDragSourceQuery = defineDocQuery<number, DocBlockDragSource | null>('doc.block.dragSource.read');

/** View-relative pointer and viewport measurements supplied by a host. */
export interface DocBlockGesturePoint {
  /** Native pointer identity used only for the active capture. */
  readonly pointerId: number;
  /** Pointer position relative to the render surface. */
  readonly point: CoordinatePoint;
  /** Current width of the render surface in view units. */
  readonly width: number;
  /** Current height of the render surface in view units. */
  readonly height: number;
}
/** Lifecycle of a Doc block move gesture. */
export enum DocBlockGesturePhase {
  /** Captures the selected root block and its initial position. */
  Begin = 'begin',
  /** Updates the visual block order. */
  Update = 'update',
  /** Advances edge scrolling with the last captured pointer. */
  Scroll = 'scroll',
  /** Completes a valid move using the contributed command. */
  End = 'end',
  /** Discards the captured move and restores the original presentation. */
  Cancel = 'cancel',
}
/** Typed input for every phase of the block move gesture. */
export type DocBlockGestureInput =
  | { readonly phase: DocBlockGesturePhase.Begin; readonly path?: readonly number[]; readonly index: number; readonly id: DocNodeId; readonly pointer: DocBlockGesturePoint; readonly reducedMotion?: boolean }
  | { readonly phase: DocBlockGesturePhase.Update | DocBlockGesturePhase.End; readonly pointer: DocBlockGesturePoint }
  | { readonly phase: DocBlockGesturePhase.Scroll | DocBlockGesturePhase.Cancel };
/** Owns the transient block drag and commits the node-contributed move command on release. */
export const HandleDocBlockGestureCommand = defineDocCommand<DocBlockGestureInput>('doc.block.gesture');
/** Read-only projection of an active block gesture. */
export interface DocBlockGestureSnapshot {
  /** Native pointer to capture or release. */
  readonly pointerId: number;
  /** Whether movement has exceeded the drag threshold. */
  readonly moved: boolean;
  /** Lane snapped by the gesture. Zero means the document body. */
  readonly dropLevel?: number;
  /** View-relative position of the block following the pointer. */
  readonly previewOrigin?: Readonly<CoordinatePoint>;
}
/** Detached projection for native pointer capture and the block grip. */
export const ReadDocBlockGestureQuery = defineDocQuery<void, DocBlockGestureSnapshot | null>('doc.block.gesture.read');
