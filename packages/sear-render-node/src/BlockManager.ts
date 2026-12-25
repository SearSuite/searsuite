import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { TextShaper } from '@searsuite/sear-render-metrics';
import {
  RichDocNode,
  RichTextInlineStyleRegistry,
  RichTextLineBoxRegistry,
  defaultRichTextParagraphLayoutDefaults,
  resolveRichTextParagraphLayout,
  isTextNode,
  DocNodeRegistry,
  type RichTextBlockLayoutProvider,
  type RichTextChar,
  type RichTextInlineStyle,
  type RichTextLine,
  type RichTextLineSpacing,
  type RichTextParagraphLayoutDefaults,
  type TextNode as RichDocTextNode,
} from '@searsuite/sear-domain-doc';
import { RichTextRunRenderRegistry } from './RichTextRunRenderRegistry';
import { SearError } from '@searsuite/sear-foundation-error';
import { placeRichTextBidiLine, resolveRichTextBidiLevels } from './RichTextBidiLayout';
import { segmentRichTextForWrapping } from './RichTextWrapSegments';

/** Measures rich-document blocks and produces wrapped rich-text layout lines. */
@Injectable()
export class BlockManager implements RichTextBlockLayoutProvider {
  /** DI token for resolving the rich-document block manager. */
  public static readonly symbol = Symbol.for('BlockManager');

  readonly #textShaper: TextShaper;
  readonly #inlineStyleRegistry: RichTextInlineStyleRegistry;
  readonly #runRenderRegistry: RichTextRunRenderRegistry;
  readonly #lineBoxRegistry: RichTextLineBoxRegistry;
  readonly #paragraphLayoutDefaults: RichTextParagraphLayoutDefaults;
  readonly #nodes: DocNodeRegistry | undefined;
  #baseFont: string | undefined;
  #isCommandExecuting: (() => boolean) | undefined;

  /** Closes direct block writes after the owning editor has assembled. */
  public enforceCommandBoundary(isCommandExecuting: () => boolean): void {
    if (this.#isCommandExecuting) throw new SearError('Block command boundary is already installed.');
    this.#isCommandExecuting = isCommandExecuting;
  }

  #assertCommandWrite(): void {
    if (this.#isCommandExecuting && !this.#isCommandExecuting()) {
      throw new SearError('Block changes must run through editor.commands.run(...).');
    }
  }

  #blocks: RichDocNode[] | RichDocTextNode[] = [];
  #inlineChars: Array<RichTextChar[] | undefined> = [];
  #blocksMeasureInfo: { width: number; height: number }[] = [];

  /** Maximum measured unwrapped block width. */
  public maxWidth: number = 0;

  /** Returns the size of the measured blocks before wrapping. */
  public getUnwrappedSize(): { width: number; height: number } {
    return {
      width: this.maxWidth,
      height: this.#blocksMeasureInfo.reduce((sum, block) => sum + block.height, 0),
    };
  }

  /** Creates a block manager from the text-shaping and rich-text services. */
  constructor(
    @Inject(TextShaper.symbol) textShaper: TextShaper,
    @Inject(RichTextInlineStyleRegistry.symbol)
    inlineStyleRegistry: RichTextInlineStyleRegistry,
    @Inject(RichTextRunRenderRegistry.symbol)
    runRenderRegistry: RichTextRunRenderRegistry,
    @Inject(RichTextLineBoxRegistry.symbol)
    lineBoxRegistry: RichTextLineBoxRegistry,
    baseFont?: string,
    paragraphLayoutDefaults: RichTextParagraphLayoutDefaults = defaultRichTextParagraphLayoutDefaults,
    @Inject(DocNodeRegistry.symbol) nodes?: DocNodeRegistry,
  ) {
    this.#textShaper = textShaper;
    this.#inlineStyleRegistry = inlineStyleRegistry;
    this.#lineBoxRegistry = lineBoxRegistry;
    this.#paragraphLayoutDefaults = paragraphLayoutDefaults;
    this.#runRenderRegistry = runRenderRegistry;
    this.#baseFont = baseFont;
    this.#nodes = nodes;
  }

  /** Creates an unshared measurement workspace for a read-only layout request. */
  public createDetached(): BlockManager {
    return new BlockManager(
      this.#textShaper,
      this.#inlineStyleRegistry,
      this.#runRenderRegistry,
      this.#lineBoxRegistry,
      this.#baseFont,
      this.#paragraphLayoutDefaults,
      this.#nodes,
    );
  }

  /** Adds a rich document block and records its measured size. */
  add(node: RichDocNode, inlineChars?: RichTextChar[]): void {
    this.#assertCommandWrite();
    this.#blocks.push(node);
    this.#inlineChars.push(inlineChars);
    this.#measureNode(node);
  }

  /** Clears all measured blocks and cached size information. */
  clear(): void {
    this.#assertCommandWrite();
    this.#blocks = [];
    this.#inlineChars = [];
    this.#blocksMeasureInfo = [];
    this.maxWidth = 0;
  }

  /** Selects the transient base font used for the next layout pass. */
  public setBaseFont(font: string): void {
    this.#assertCommandWrite();
    this.#baseFont = font;
  }

  /** Measures one inline leaf without deciding which paragraph or container owns it. */
  public measureInline(node: RichDocNode | RichDocTextNode, childIndex: number, parent?: RichDocNode): RichTextChar[] {
    if (!(this.#nodes?.isTextType(node.type) ?? isTextNode(node))) return [];
    const chars = this.#measureWords(
      (node as RichDocTextNode).text ?? '',
      this.#inlineStyleRegistry.readTextNodeStyle(node, this.#nodes?.inlineDefaults(parent)),
      childIndex,
    );
    return this.#nodes?.isInlineBreakType(node.type)
      ? chars.map((char) => ({ ...char, width: 0, lineBreak: true }))
      : chars;
  }

  #measureNodeChars(node: RichDocNode, supplied?: RichTextChar[]): RichTextChar[] {
    const chars =
      supplied ??
      (node.content as Array<RichDocNode | RichDocTextNode>).flatMap((child, childIndex) => {
        return this.measureInline(child, childIndex, node);
      });
    const resolved = resolveRichTextBidiLevels(chars);
    if (resolved === chars) return chars;
    return this.#shapeBidiChars(resolved);
  }

  #shapeBidiChars(resolved: RichTextChar[]): RichTextChar[] {
    // Shape homogeneous directional/style runs, so native shaping and visual boxes agree.
    const result: RichTextChar[] = [];
    for (let start = 0; start < resolved.length; ) {
      let end = start + 1;
      while (
        end < resolved.length &&
        resolved[end].bidiLevel === resolved[start].bidiLevel &&
        resolved[end].textNodeIndex === resolved[start].textNodeIndex &&
        !resolved[end].lineBreak &&
        !resolved[start].lineBreak &&
        !resolved[end].tabStopWidth &&
        !resolved[start].tabStopWidth
      )
        end++;
      const run = resolved.slice(start, end);
      const measured =
        run[0].lineBreak || run[0].tabStopWidth
          ? run.map((char) => ({ ...char, textNodeOffset: 0 }))
          : this.#measureWords(
              run.map((char) => char.char).join(''),
              run[0].style,
              run[0].textNodeIndex,
              (run[0].bidiLevel ?? 0) % 2 === 1 ? 'rtl' : 'ltr',
            );
      for (const char of measured)
        result.push({
          ...char,
          textNodeOffset: (run[0].textNodeOffset ?? 0) + (char.textNodeOffset ?? 0),
          bidiLevel: run[0].bidiLevel ?? 0,
          bidiParagraphLevel: run[0].bidiParagraphLevel ?? 0,
        });
      start = end;
    }
    return result;
  }

  #measureNode(node: RichDocNode): void {
    const words = this.#measureNodeChars(node, this.#inlineChars[this.#blocks.length - 1]);
    this.#blocksMeasureInfo.push({
      width: words.reduce((sum, w) => sum + w.width, 0),
      height: words.reduce((max, w) => Math.max(max, w.height), 0),
    });
    this.maxWidth = Math.max(this.maxWidth, this.#blocksMeasureInfo[this.#blocksMeasureInfo.length - 1].width);
  }

  #measureWords(
    text: string,
    style?: RichTextInlineStyle,
    textNodeIndex?: number,
    direction?: 'ltr' | 'rtl',
  ): RichTextChar[] {
    const sourceText = text || ' ';
    const font = this.#runRenderRegistry.resolveFont(this.#baseFont ?? '16px sans-serif', style);
    const shaped = this.#textShaper.shape({ text: sourceText, font, ...(direction ? { direction } : {}) });
    const caretByOffset = new Map(shaped.caretStops.map((stop) => [stop.textOffset, stop.x]));
    const ranges =
      shaped.clusters.length > 0
        ? shaped.clusters.map((cluster) => ({ start: cluster.textStart, end: cluster.textEnd }))
        : tokenizeGraphemes(sourceText).map((word, index, all) => {
            const start = all.slice(0, index).join('').length;
            return { start, end: start + word.length };
          });
    const height = Math.max(1, shaped.height);
    const ascent = shaped.fontAscent ?? height;
    const descent = shaped.fontDescent ?? Math.max(0, height - ascent);
    const tabStopWidth = text.includes('\t') ? Math.max(1, this.#textShaper.shape({ text: ' ', font }).width * 8) : 0;
    const chars = ranges.map((range) => {
      const startX = caretByOffset.get(range.start) ?? 0;
      const endX = caretByOffset.get(range.end) ?? startX;
      const char = this.#createChar(
        text ? sourceText.slice(range.start, range.end) : '',
        Math.max(0, endX - startX),
        height,
        ascent,
        descent,
        shaped.fontLineGap,
        style,
        textNodeIndex,
        range.start,
      );
      return char.char === '\t' ? { ...char, width: tabStopWidth, tabStopWidth } : char;
    });
    if (!text) return [this.#createChar('', 0, height, ascent, 0, undefined, style, textNodeIndex, 0)];
    return chars;
  }

  #createChar(
    char: string,
    width: number,
    height: number,
    fontAscent: number,
    fontDescent: number,
    fontLineGap: number | undefined,
    style?: RichTextInlineStyle,
    textNodeIndex?: number,
    textNodeOffset?: number,
  ): RichTextChar {
    return {
      char,
      width,
      height,
      fontAscent,
      fontDescent,
      ...(fontLineGap !== void 0 ? { fontLineGap } : {}),
      ...(style ? { style } : {}),
      ...(textNodeIndex !== void 0 ? { textNodeIndex } : {}),
      ...(textNodeOffset !== void 0 ? { textNodeOffset } : {}),
    };
  }

  /** Calculates a flattened list of wrapped rich-text lines for all blocks. */
  public calculateLayout(width: number): RichTextLine[] {
    return this.#blocks
      .map((block, index) => {
        const paragraphLayout = resolveRichTextParagraphLayout(block, this.#paragraphLayoutDefaults);
        const words = this.#measureNodeChars(block, this.#inlineChars[index]);
        return this.#wrapLines(words, width, paragraphLayout.lineSpacing);
      })
      .flat();
  }

  /** Calculates wrapped rich-text lines per paragraph while preserving paragraph mapping. */
  public calculateLayoutPerParagraph(width: number): RichTextLine[][] {
    return this.#blocks.map((block, index) => {
      const paragraphLayout = resolveRichTextParagraphLayout(block, this.#paragraphLayoutDefaults);
      const words = this.#measureNodeChars(block, this.#inlineChars[index]);
      const lines = this.#wrapLines(words, width, paragraphLayout.lineSpacing);
      const defaultChars = this.#measureWords(' ');
      const emptyLineBox = this.#lineBoxRegistry.resolve({
        chars: defaultChars,
        lineSpacing: paragraphLayout.lineSpacing,
      });
      return lines.length > 0
        ? lines
        : [
            {
              chars: [],
              width: 0,
              height: this.#defaultLineHeight(),
              fontAscent: this.#defaultFontAscent(),
              fontDescent: Math.max(0, this.#defaultLineHeight() - this.#defaultFontAscent()),
              lineBox: emptyLineBox,
            },
          ];
    });
  }

  #defaultLineHeight(): number {
    const words = this.#measureWords(' ');
    return words[0]?.height ?? 14;
  }

  #defaultFontAscent(): number {
    const words = this.#measureWords(' ');
    return words[0]?.fontAscent ?? this.#defaultLineHeight();
  }

  #wrapLines(chars: RichTextChar[], maxWidth: number, lineSpacing: RichTextLineSpacing): RichTextLine[] {
    const lines: RichTextLine[] = [];
    let line: typeof chars = [];
    let lineWidth = 0;
    const flush = (): void => {
      if (!line.length) return;
      lines.push(
        this.#createLine(
          line,
          lineWidth,
          line.reduce((height, char) => Math.max(height, char.height), 0),
          line.reduce((ascent, char) => Math.max(ascent, char.fontAscent), 0),
          lineSpacing,
        ),
      );
      line = [];
      lineWidth = 0;
    };
    const append = (source: RichTextChar, allowOverflow = false): void => {
      if (source.lineBreak) {
        line.push(source);
        flush();
        return;
      }
      let char = source;
      if (source.tabStopWidth) char = { ...source, width: source.tabStopWidth - (lineWidth % source.tabStopWidth) };
      if (line.length && lineWidth + char.width > maxWidth && !allowOverflow) {
        flush();
        if (source.tabStopWidth) char = { ...source, width: source.tabStopWidth };
      }
      line.push(char);
      lineWidth += char.width;
    };
    const text = chars.map((char) => char.char).join('');
    let charIndex = 0,
      offset = 0;
    for (const segment of segmentRichTextForWrapping(text)) {
      const token: RichTextChar[] = [];
      while (charIndex < chars.length && offset < segment.end) {
        const char = chars[charIndex++];
        token.push(char);
        offset += char.char.length;
      }
      const width = token.reduce((sum, char) => sum + char.width, 0);
      if (segment.word && width <= maxWidth) {
        if (line.length && lineWidth + width > maxWidth) flush();
        token.forEach((char) => append(char));
      } else {
        token.forEach((char) => {
          if (/^ +$/u.test(char.char) && line.length && lineWidth + char.width > maxWidth) {
            append({ ...char, width: 0 });
          } else append(char, isPunctuation(char.char));
        });
      }
    }
    // Empty text leaves still carry metrics and an addressable insertion position.
    while (charIndex < chars.length) append(chars[charIndex++]);
    flush();
    return lines;
  }

  #createLine(
    chars: RichTextChar[],
    width: number,
    height: number,
    fontAscent: number,
    lineSpacing: RichTextLineSpacing,
  ): RichTextLine {
    // Wrapping changes native joining context at each edge of an RTL run.
    if (chars.some((char) => char.bidiLevel !== undefined)) {
      chars = this.#shapeBidiChars(chars);
      width = chars.reduce((sum, char) => sum + char.width, 0);
    }
    const fontDescent = chars.reduce(
      (max, char) => Math.max(max, char.fontDescent ?? Math.max(0, char.height - char.fontAscent)),
      0,
    );
    const lineBox = this.#lineBoxRegistry.resolve({ chars, lineSpacing });
    return { chars: placeRichTextBidiLine(chars), width, height, fontAscent, fontDescent, lineBox };
  }
}

function isPunctuation(ch: string): boolean {
  return /\p{P}/u.test(ch);
}

function tokenizeGraphemes(text: string, locale: string = 'default'): string[] {
  const internationalization = Intl as typeof Intl & {
    Segmenter?: new (locale: string, options: { granularity: 'grapheme' }) => {
      segment(input: string): Iterable<{ segment: string }>;
    };
  };
  if (typeof internationalization.Segmenter === 'function') {
    const segmenter = new internationalization.Segmenter(locale, {
      granularity: 'grapheme',
    });
    return Array.from(segmenter.segment(text), (segment) => segment.segment);
  }
  return [text];
}
