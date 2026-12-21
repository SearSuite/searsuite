import { defineDocCommand, defineDocQuery } from '@searsuite/sear-assembly-commands';
import { type TextClipboardData } from '@searsuite/sear-domain-commands';
import { type DocSelectionState } from '@searsuite/sear-domain-doc';
import { type DocClipboardSelection } from './readDocClipboardSelection';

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
