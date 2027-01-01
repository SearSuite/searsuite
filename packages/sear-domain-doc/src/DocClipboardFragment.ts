import { type DocTextBlockChoice } from './DocNodeRegistry';
import { type DocSelectionState } from './DocSelectionState';
import { type Schema } from './RichDocSchema';

/** Portable selected text blocks, before assigning identities in the destination editor. */
export interface DocClipboardFragment {
  /** Distinguish whole block handles from a continuous text range through structural blocks. */
  readonly boundary?: 'blocks' | 'text';
  readonly blocks: readonly Schema[];
  /** Text transfer projection supplied by the semantic selection owner. */
  readonly plainText?: string;
}
/** Canonical native formats supported by document clipboard codecs. */
export const DocClipboardMime = {
  Text: 'text/plain',
  Html: 'text/html',
  Fragment: 'application/x-searsuite-doc-fragment',
} as const;
/** Editor-local default schema types available to host or feature codecs. */
export interface DocClipboardCodecContext {
  /** Companion plain text, when provided alongside a rich clipboard representation. */
  readonly plainText?: string | undefined;
  /** Semantic source during capture or destination during paste, when supplied by the host. */
  readonly selection?: DocSelectionState;
  readonly defaultBlockType: string;
  /** Semantic presets supported by the destination or source editor. */
  readonly textBlocks?: readonly DocTextBlockChoice[];
  readonly defaultTextType: string;
  /** Optional registered inline break type; absent hosts may fall back to block breaks. */
  readonly inlineBreakType?: string | undefined;
}
/** Optional format codec; host implementations may translate HTML without exposing native nodes. */
export interface DocClipboardCodecDefinition {
  readonly mimeType: string;
  readonly priority: number;
  /** Opts the current selection into native custom-format recovery and decoding. */
  readonly acceptsSelection?: (selection: DocSelectionState) => boolean;
  encode(fragment: DocClipboardFragment, context: DocClipboardCodecContext): string | null;
  decode(value: string, context: DocClipboardCodecContext): DocClipboardFragment | null;
}
