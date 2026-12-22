import { type BoardNode } from '@searsuite/sear-domain-board';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type RenderContext, type RenderViewportSize } from '@searsuite/sear-render-context';
import { type ViewExtension } from '@searsuite/sear-render-event-engine';
import { type NodeProperties } from '@searsuite/sear-render-node';
import { type BoardCameraState } from './BoardCamera';
import { type SearCoreBoard } from './SearCoreBoard';

/** Detached camera and viewport values for the current Board frame. */
export interface BoardViewFrame {
  readonly camera: BoardCameraState;
  readonly viewport: RenderViewportSize;
}

/** Common Board presentation hooks, including viewport decorations behind the spatial scene. */
export interface BoardPresentationExtension extends ViewExtension<SearCoreBoard, NodeProperties> {
  /** Draws a viewport-wide background in camera-relative logical units before spatial nodes. */
  paintBackground?(context: RenderContext, frame: BoardViewFrame): void;
  /** Projects a placement's transient bounds without changing its committed resource or geometry. */
  projectPlacement?(placement: BoardNode): PositionRectProps | undefined;
  /** Paints view decorations over the spatial scene in world coordinates. */
  paintOverlay?(context: RenderContext, frame: BoardViewFrame): void;
}
