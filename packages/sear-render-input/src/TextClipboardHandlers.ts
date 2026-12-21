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
  readonly onCopy?: () => TextClipboardData | null;
  readonly onCut?: () => TextClipboardWritePlan | null;
  readonly onPaste?: (data: TextClipboardData) => void;
}
