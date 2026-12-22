import { type SheetCommandResult } from '../SheetCommand';

/** Moves a contiguous block before a boundary in the original axis (0 through size). */
export interface SheetMoveAxisInput {
  readonly index: number;
  readonly count?: number;
  readonly before: number;
}

/** Result of an axis move, including hosts that commit the authoritative selection themselves. */
export interface SheetMoveAxisResult extends SheetCommandResult {
  readonly selectionHandled?: boolean;
}
