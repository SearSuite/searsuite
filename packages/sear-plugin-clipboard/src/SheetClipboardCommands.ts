import { defineSheetCommand, type SheetCommandResult } from '@searsuite/sear-assembly-commands';
import type { SheetClipboardCellPoint, SheetClipboardPayload } from './SheetClipboardContracts';
import type { SheetPasteMode } from './SheetPasteMode';

/** Optional explicit range; omitted means the current editor selection. */
export interface SheetCopyRangeInput {
  readonly range?: SheetClipboardRangeInput;
}

/** Inclusive range accepted by clipboard commands. */
export interface SheetClipboardRangeInput {
  readonly start: SheetClipboardCellPoint;
  readonly end: SheetClipboardCellPoint;
}

/** Result shared by copy and cut commands. */
export interface SheetClipboardCommandResult extends SheetCommandResult {
  readonly range: SheetClipboardRangeInput;
  readonly payload: SheetClipboardPayload;
}

/** Committed target range, used by hosts to select the pasted cells. */
export interface SheetPasteRangeResult extends SheetCommandResult {
  readonly range: SheetClipboardRangeInput;
  readonly workbookMove?: true;
}

/** Input for pasting a previously decoded or host-read clipboard payload. */
export interface SheetPasteRangeInput {
  readonly payload: SheetClipboardPayload;
  /** Top-left target; omitted means the current selection's top-left cell. */
  readonly target?: SheetClipboardCellPoint;
  /** Structured channel selection. Plain-text payloads contain values only. */
  readonly mode?: SheetPasteMode;
}

/** Typed command that snapshots a range without mutating sheet state. */
export const CopyRangeCommand = defineSheetCommand<SheetCopyRangeInput | void, SheetClipboardCommandResult>(
  'clipboard.copyRange',
);
export const CopyCommand = CopyRangeCommand;

/** Typed command that snapshots and clears a range in one sheet transaction. */
export const CutRangeCommand = defineSheetCommand<SheetCopyRangeInput | void, SheetClipboardCommandResult>(
  'clipboard.cutRange',
);
export const CutCommand = CutRangeCommand;

/** Cancels a pending cut without changing any cell content. */
export const CancelCutRangeCommand = defineSheetCommand<void | { readonly cutId: string }>('clipboard.cancelCutRange');

/** Typed command that decodes and writes a payload through the normal sheet transaction boundary. */
export const PasteRangeCommand = defineSheetCommand<SheetPasteRangeInput, SheetPasteRangeResult>(
  'clipboard.pasteRange',
);
export const PasteCommand = PasteRangeCommand;
