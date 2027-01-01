import { type Platform } from '@searsuite/sear-foundation-platform';
import { decodeSheetClipboardFormats, encodeSheetClipboardFormats } from '@searsuite/sear-plugin-clipboard';
import { type TextClipboardHandlers } from '@searsuite/sear-render-input';
import { type createSheetClipboardActions } from './SheetClipboardActions';

/** Bridges shared Sheet clipboard actions to a host's synchronous native clipboard stream. */
export function createSheetTextClipboardHandlers(
  actions: ReturnType<typeof createSheetClipboardActions>,
  platform: Platform,
  refresh: () => void,
  onCutError?: (error: unknown) => void,
  onPasteError: (error: unknown) => void = error => platform.warn('Clipboard paste failed.', error),
): TextClipboardHandlers {
  return {
    onCopy: () => {
      try {
        const captured = actions.capture(false);
        if (!captured) return null;
        refresh();
        return { formats: encodeSheetClipboardFormats(captured.payload) };
      } catch (error) {
        platform.warn('Clipboard copy failed.', error);
        return null;
      }
    },
    onCut: () => {
      try {
        const captured = actions.capture(true);
        if (!captured) return null;
        return {
          data: { formats: encodeSheetClipboardFormats(captured.payload) },
          commit: () => { captured.commit?.(); refresh(); },
          cancel: () => { captured.cancel?.(); refresh(); },
        };
      } catch (error) {
        if (onCutError) onCutError(error);
        else platform.warn('Clipboard cut failed.', error);
        return null;
      }
    },
    onPaste: ({ formats }) => {
      try {
        const payload = decodeSheetClipboardFormats(formats);
        if (!payload) return;
        const completion = actions.paste(payload);
        if (completion) void completion.then(refresh).catch(onPasteError);
        else refresh();
      } catch (error) {
        onPasteError(error);
      }
    },
  };
}
