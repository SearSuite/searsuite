import { type Schema } from './RichDocSchema';

/** Portable selected text blocks, before assigning identities in the destination editor. */
export interface DocClipboardFragment {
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
  readonly defaultBlockType: string;
  readonly defaultTextType: string;
  /** Optional registered inline break type; absent hosts may fall back to block breaks. */
  readonly inlineBreakType?: string | undefined;
}
/** Optional format codec; host implementations may translate HTML without exposing native nodes. */
export interface DocClipboardCodecDefinition {
  readonly mimeType: string;
  readonly priority: number;
  encode(fragment: DocClipboardFragment, context: DocClipboardCodecContext): string | null;
  decode(value: string, context: DocClipboardCodecContext): DocClipboardFragment | null;
}
