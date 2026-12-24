import { defineDocCommand, defineDocQuery, type DocCommandResult } from '@searsuite/sear-assembly-commands';
import { type TextClipboardData } from '@searsuite/sear-domain-commands';
import { type DocSelectionState } from '@searsuite/sear-domain-doc';
import { type DocClipboardSelection } from './readDocClipboardSelection';

/** Requests the optional structured format contributed for the current paste destination. */
export const ReadDocPasteFormatQuery = defineDocQuery<void, string | null>('doc.clipboard.readPasteFormat');

/** Captured document formats plus the token checked when completing a cut. */
export interface DocClipboardCapture extends DocClipboardSelection {
  readonly data: TextClipboardData;
}
/** Reads detached data for the active nonempty selection without writing a host clipboard. */
export const ReadDocClipboardSelectionQuery = defineDocQuery<void, DocClipboardCapture | null>(
  'doc.clipboard.readSelection',
);
/** Deletes a captured selection only after its native clipboard write succeeded. */
export const CutDocSelectionCommand = defineDocCommand<{
  readonly selection: DocSelectionState;
  readonly signature: string;
}>('doc.clipboard.cutSelection');
/** Pastes the best supported clipboard representation as one transaction. */
export const PasteDocClipboardCommand = defineDocCommand<{
  readonly data: TextClipboardData;
  readonly plainText?: boolean;
}>('doc.clipboard.paste');

/** Requests the host's native copy operation for the current selection. */
export const CopyDocSelectionCommand = defineDocCommand<void>('doc.clipboard.copySelection');

/** Captures the portable selection for a native copy or cut event. */
export const CaptureDocClipboardSelectionCommand = defineDocCommand<void, DocCommandResult & {
  readonly capture: DocClipboardCapture | null;
}>('doc.clipboard.captureSelection');
