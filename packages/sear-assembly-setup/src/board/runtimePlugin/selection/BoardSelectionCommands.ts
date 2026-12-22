import { defineQuery } from '@searsuite/sear-assembly-commands';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { defineStateObservation } from '@searsuite/sear-foundation-subscription';
import { type CoordinatePoint } from '@searsuite/sear-render-context';
import { type BoardResizeCorner } from './BoardSelectionGeometry';

/** Board selection identities are local to the presentation and independent of document data. */
export const SetBoardSelectionCommand = defineCommand<'board', readonly string[], void>('board.selection.set');
export const ReadBoardSelectionQuery = defineQuery<void, readonly string[]>('board.selection.read');
export const BoardSelectionObservation = defineStateObservation<readonly string[]>('board.selection');
export const CancelBoardGestureCommand = defineCommand<'board', void, void>('board.selection.cancelGesture');
export const MoveBoardSelectionCommand = defineCommand<'board', CoordinatePoint, void>('board.selection.move');

export interface BoardPointerPosition {
  readonly view: CoordinatePoint;
  readonly shiftKey?: boolean;
}

export interface BeginBoardGesture extends BoardPointerPosition {
  readonly targetId?: string;
  readonly corner?: BoardResizeCorner;
}

export const BeginBoardGestureCommand = defineCommand<'board', BeginBoardGesture, void>('board.selection.beginGesture');
export const UpdateBoardGestureCommand = defineCommand<'board', BoardPointerPosition, void>(
  'board.selection.updateGesture',
);
export const EndBoardGestureCommand = defineCommand<'board', BoardPointerPosition, void>('board.selection.endGesture');
