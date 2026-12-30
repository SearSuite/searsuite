import { type TextClipboardData } from '@searsuite/sear-domain-commands';

/** A cut keeps its deletion deferred until the native clipboard accepted all supplied formats. */
export interface TextClipboardWritePlan {
  readonly data: TextClipboardData;
  commit(): void;
  /** Discards transient cut intent if the native write fails. */
  cancel?(): void;
}
/** Optional native clipboard stream, independent from printable text and IME subscribers. */
export interface TextClipboardHandlers {
  /** Leave native clipboard handling untouched when the active scope has no matching owner. */
  readonly accepts?: (action: 'onCopy' | 'onCut' | 'onPaste') => boolean;
  readonly onCopy?: () => TextClipboardData | null;
  readonly onCut?: () => TextClipboardWritePlan | null;
  /** Optional custom channel missing from a text-only event, scoped to the original input target. */
  readonly capturePasteFormat?: () => { readonly type: string; isCurrent(): boolean } | undefined;
  readonly onPaste?: (data: TextClipboardData) => void;
}
