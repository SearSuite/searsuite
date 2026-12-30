import { type TextClipboardData } from '@searsuite/sear-domain-commands';

/** A cut keeps its deletion deferred until the native clipboard accepted all supplied formats. */
export interface TextClipboardWritePlan {
  /** Clipboard representations prepared from the selection before the cut. */
  readonly data: TextClipboardData;
  /** Apply the deferred edit after all native writes succeed. */
  commit(): void;
  /** Discards transient cut intent if the native write fails. */
  cancel?(): void;
}
/** Optional native clipboard stream, independent from printable text and IME subscribers. */
export interface TextClipboardHandlers {
  /** Leave native clipboard handling untouched when the active scope has no matching owner. */
  readonly accepts?: (action: 'onCopy' | 'onCut' | 'onPaste') => boolean;
  /** Serialize the selection for copying or return null to decline. */
  readonly onCopy?: () => TextClipboardData | null;
  /** Prepare the cut without changing the selection until the native write succeeds. */
  readonly onCut?: () => TextClipboardWritePlan | null;
  /** Optional custom channel missing from a text-only event, scoped to the original input target. */
  readonly capturePasteFormat?: () => { readonly type: string; isCurrent(): boolean } | undefined;
  /** Deliver the available formats to the active paste handler. */
  readonly onPaste?: (data: TextClipboardData) => void;
}
