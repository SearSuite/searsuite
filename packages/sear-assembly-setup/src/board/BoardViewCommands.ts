import { defineCommand } from '@searsuite/sear-foundation-common';
import { defineQuery } from '@searsuite/sear-assembly-commands';
import { defineStateObservation } from '@searsuite/sear-foundation-subscription';
import { type BoardCameraState } from '@searsuite/sear-assembly-core';
import { type CoordinatePoint, type RenderViewportSize } from '@searsuite/sear-render-context';

/** Logical size and raster density of the Board presentation. */
export type BoardViewport = RenderViewportSize;

/** Request a camera pan using the supplied displacement. */
export const PanBoardCameraCommand = defineCommand<'board', CoordinatePoint, void>('board.camera.pan');
/** Apply a new zoom while keeping the supplied anchor in place. */
export const ZoomBoardCameraCommand = defineCommand<
  'board',
  { readonly zoom: number; readonly anchor: CoordinatePoint },
  void
>('board.camera.zoom');
/** Resize the Board's logical viewport and backing target. */
export const ResizeBoardViewportCommand = defineCommand<'board', BoardViewport, void>('board.viewport.resize');
/** Request a Board render through the editor command bus. */
export const RenderBoardCommand = defineCommand<'board', void, void>('board.render');
/** Read the active camera's position and scale. */
export const ReadBoardCameraQuery = defineQuery<void, BoardCameraState>('board.camera.read');
/** Localized accessibility labels for the zoom controls of this presentation. */
export const ReadBoardZoomLabelsQuery = defineQuery<void, {
  readonly zoomIn: string;
  readonly zoomOut: string;
}>('board.camera.readZoomLabels');
/** Observe camera position and zoom changes for this Board. */
export const BoardCameraObservation = defineStateObservation<BoardCameraState>('board.camera');

/** Current pan modifier and captured pointer for this mount. */
export interface BoardPanGestureState {
  /** Whether the pan modifier is currently active. */
  readonly ready: boolean;
  /** Captured pointer identifier during an active pan, when available. */
  readonly pointerId?: number;
}
/** Observe the pan modifier and active pointer capture for this mount. */
export const BoardPanGestureObservation = defineStateObservation<BoardPanGestureState>('board.camera.panGesture');

/** Camera pan gesture lifecycle. */
export enum BoardPanGesturePhase {
  /** Enables panning while the pan modifier is held. */
  Ready = 'ready',
  /** Leaves pan mode after the modifier is released. */
  Idle = 'idle',
  /** Captures the starting pointer without moving the camera. */
  Begin = 'begin',
  /** Pans by the difference from the previous pointer position. */
  Update = 'update',
  /** Releases the active pointer after panning. */
  End = 'end',
  /** Releases the active pointer when capture is interrupted. */
  Cancel = 'cancel',
}
/** Pointer input for a captured camera pan. */
export type BoardPanGestureInput =
  | { readonly phase: BoardPanGesturePhase.Ready | BoardPanGesturePhase.Idle }
  | { readonly phase: BoardPanGesturePhase.Begin | BoardPanGesturePhase.Update; readonly pointerId: number; readonly point: CoordinatePoint }
  | { readonly phase: BoardPanGesturePhase.End | BoardPanGesturePhase.Cancel; readonly pointerId: number };
/** Captures a pan anchor and translates subsequent pointer positions into camera pan commands. */
export const HandleBoardPanGestureCommand = defineCommand<'board', BoardPanGestureInput, void>('board.camera.panGesture');
