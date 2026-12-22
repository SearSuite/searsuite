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
