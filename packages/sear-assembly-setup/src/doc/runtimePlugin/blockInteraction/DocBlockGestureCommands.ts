import { defineDocCommand, defineDocQuery } from '@searsuite/sear-assembly-commands';
import { type DocNodeId } from '@searsuite/sear-domain-doc';
import { type CoordinatePoint } from '@searsuite/sear-render-context';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';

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
  /** Updates the detached insertion guide. */
  Update = 'update',
  /** Completes a valid move using the contributed command. */
  End = 'end',
  /** Discards the captured block and guide. */
  Cancel = 'cancel',
}
/** Typed input for every phase of the block move gesture. */
export type DocBlockGestureInput =
  | { readonly phase: DocBlockGesturePhase.Begin; readonly index: number; readonly id: DocNodeId; readonly pointer: DocBlockGesturePoint }
  | { readonly phase: DocBlockGesturePhase.Update | DocBlockGesturePhase.End; readonly pointer: DocBlockGesturePoint }
  | { readonly phase: DocBlockGesturePhase.Cancel };
/** Owns the transient block drag and commits the node-contributed move command on release. */
export const HandleDocBlockGestureCommand = defineDocCommand<DocBlockGestureInput>('doc.block.gesture');
/** Read-only projection of an active block gesture. */
export interface DocBlockGestureSnapshot {
  /** Native pointer to capture or release. */
  readonly pointerId: number;
  /** Whether movement has exceeded the drag threshold. */
  readonly moved: boolean;
  /** View-relative insertion guide for the host to paint. */
  readonly guide?: PositionRectProps;
}
/** Detached projection for native pointer capture and the drop guide. */
export const ReadDocBlockGestureQuery = defineDocQuery<void, DocBlockGestureSnapshot | null>('doc.block.gesture.read');
