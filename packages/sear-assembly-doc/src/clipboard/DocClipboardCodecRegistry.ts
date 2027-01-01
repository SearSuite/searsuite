import {
  DocClipboardMime,
  type DocClipboardCodecContext,
  type DocClipboardCodecDefinition,
  type DocClipboardFragment,
  type DocSelectionState,
} from '@searsuite/sear-domain-doc';
import { type TextClipboardData } from '@searsuite/sear-domain-commands';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';

/** Editor-local native format codecs; structured and plain text are usable in Headless. */
@Injectable()
export class DocClipboardCodecRegistry {
  public static readonly symbol = Symbol.for('DocClipboardCodecRegistry');
  readonly #codecs = new Map<string, DocClipboardCodecDefinition>();
  #assertWrite: (() => void) | undefined;
  #destroyed = false;

  public constructor() {
    this.register({
      mimeType: DocClipboardMime.Text,
      priority: 0,
      encode: (fragment) =>
        fragment.plainText ?? fragment.blocks
          .map((block) => block.content?.map((node) => ('text' in node ? node.text ?? '' : '')).join('') ?? '')
          .join('\n'),
      decode: (text, context) =>
        text.length
          ? {
              blocks: text
                .replace(/\r\n?/g, '\n')
                .split('\n')
                .map((text) => ({
                  type: context.defaultBlockType,
                  content: [{ type: context.defaultTextType, text }],
                })),
            }
          : null,
    });
    this.register({
      mimeType: DocClipboardMime.Fragment,
      priority: 100,
      encode: (fragment) => JSON.stringify({ kind: 'searsuite.doc-fragment', version: 1, boundary: fragment.boundary, blocks: fragment.blocks }),
      decode: (text) => {
        const value: unknown = JSON.parse(text);
        if (
          !value ||
          typeof value !== 'object' ||
          Reflect.get(value, 'kind') !== 'searsuite.doc-fragment' ||
          Reflect.get(value, 'version') !== 1 ||
          !Array.isArray(Reflect.get(value, 'blocks'))
        )
          return null;
        const boundary = Reflect.get(value, 'boundary');
        return {
          blocks: Reflect.get(value, 'blocks'),
          ...(boundary === 'text' || boundary === 'blocks' ? { boundary } : {}),
        };
      },
    });
  }

  /** Restricts retained registrations to commands once the editor has initialized. */
  public enforceWriteBoundary(assertWrite: () => void): void {
    if (this.#assertWrite) throw new SearError('Doc clipboard codec boundary is already installed.');
    this.#assertWrite = assertWrite;
    Object.freeze(this);
  }

  /** Adds one format owner without changing any other editor; disposal removes only this registration. */
  public register(codec: DocClipboardCodecDefinition): () => void {
    this.#assertWrite?.();
    if (this.#destroyed) throw new SearError('Doc clipboard codecs have been destroyed.');
    if (this.#codecs.has(codec.mimeType)) throw new SearError(`Duplicate Doc clipboard format: ${codec.mimeType}`);
    const registered = Object.freeze({ ...codec });
    this.#codecs.set(codec.mimeType, registered);
    return () => {
      if (this.#codecs.get(codec.mimeType) !== registered) return;
      this.#assertWrite?.();
      this.#codecs.delete(codec.mimeType);
    };
  }

  /** Encodes all contributed formats without writing a host clipboard. */
  public encode(fragment: DocClipboardFragment, context: DocClipboardCodecContext): TextClipboardData {
    const formats: Record<string, string> = {};
    for (const codec of this.#codecs.values()) {
      const value = codec.encode(fragment, context);
      if (value !== null) formats[codec.mimeType] = value;
    }
    const portableFormat = context.selection && this.preferredPasteFormat(context.selection);
    return portableFormat && formats[portableFormat] ? { formats, portableFormat } : { formats };
  }

  /** Selects the destination owner's optional native channel in the same order as decoding. */
  public preferredPasteFormat(selection: DocSelectionState): string | null {
    return this.#orderedCodecs().find((codec) => codec.acceptsSelection?.(selection))?.mimeType ?? null;
  }

  #orderedCodecs() {
    return [...this.#codecs.values()].sort((a, b) => b.priority - a.priority);
  }

  /** Chooses the highest-priority usable format; validation precedes any document edits. */
  public decode(
    data: TextClipboardData,
    context: DocClipboardCodecContext,
    accept: (fragment: DocClipboardFragment) => boolean,
  ): DocClipboardFragment | null {
    for (const codec of this.#orderedCodecs()) {
      const value = data.formats[codec.mimeType];
      if (typeof value !== 'string') continue;
      try {
        if (codec.acceptsSelection && (!context.selection || !codec.acceptsSelection(context.selection))) continue;
        const fragment = codec.decode(value, codec.mimeType === DocClipboardMime.Html
          ? { ...context, plainText: data.formats[DocClipboardMime.Text] }
          : context);
        if (fragment && accept(fragment)) return fragment;
      } catch {
        // Invalid optional formats fall back to another supplied representation before editing.
      }
    }
    return null;
  }

  /** Releases contributed codecs at editor teardown. */
  public destroy(): void {
    if (this.#destroyed) return;
    this.#assertWrite?.();
    this.#destroyed = true;
    this.#codecs.clear();
  }
}
