import { type InlineStyleState } from '@searsuite/sear-domain-doc';
import { defineStateObservation } from '@searsuite/sear-foundation-subscription';

/** Current inline-style availability and activation for the embedded selection. */
export const SheetEmbeddedInlineStyleObservation =
  defineStateObservation<InlineStyleState>('sheet.embedded.inlineStyles');

/** Undo and redo availability for the active embedded cell edit. */
export interface SheetEmbeddedEditHistoryState {
  readonly editing: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

export const SheetEmbeddedEditHistoryObservation =
  defineStateObservation<SheetEmbeddedEditHistoryState>('sheet.embedded.editHistory');
