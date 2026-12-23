import { defineCommand } from '@searsuite/sear-foundation-common';
import { defineQuery } from '@searsuite/sear-assembly-commands';
import { defineStateObservation } from '@searsuite/sear-foundation-subscription';
import { type BoardCameraState } from '@searsuite/sear-assembly-core';
import { type CoordinatePoint, type RenderViewportSize } from '@searsuite/sear-render-context';

export type BoardViewport = RenderViewportSize;

export const PanBoardCameraCommand = defineCommand<'board', CoordinatePoint, void>('board.camera.pan');
export const ZoomBoardCameraCommand = defineCommand<
  'board',
  { readonly zoom: number; readonly anchor: CoordinatePoint },
  void
>('board.camera.zoom');
export const ResizeBoardViewportCommand = defineCommand<'board', BoardViewport, void>('board.viewport.resize');
export const RenderBoardCommand = defineCommand<'board', void, void>('board.render');
export const ReadBoardCameraQuery = defineQuery<void, BoardCameraState>('board.camera.read');
export const BoardCameraObservation = defineStateObservation<BoardCameraState>('board.camera');

/** Camera pan gesture lifecycle. */
export enum BoardPanGesturePhase {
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
  | { readonly phase: BoardPanGesturePhase.Begin | BoardPanGesturePhase.Update; readonly pointerId: number; readonly point: CoordinatePoint }
  | { readonly phase: BoardPanGesturePhase.End | BoardPanGesturePhase.Cancel; readonly pointerId: number };
/** Captures a pan anchor and translates subsequent pointer positions into camera pan commands. */
export const HandleBoardPanGestureCommand = defineCommand<'board', BoardPanGestureInput, void>('board.camera.panGesture');
