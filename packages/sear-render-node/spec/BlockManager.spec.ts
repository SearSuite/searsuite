import { BlockManager, RichTextRunRenderRegistry } from '../src';
import {
  DocNodeRegistry,
  ParagraphNode,
  TextNode,
  RichTextInlineStyleRegistry,
  RichTextLineBoxRegistry,
  registerParagraphDocNode,
  registerTextDocNode,
} from '@searsuite/sear-domain-doc';

beforeAll(function registerBlockManagerSpecDocNodes() {
  const registry = new DocNodeRegistry();
  registerParagraphDocNode(registry);
  registerTextDocNode(registry);
});

function paragraph(text: string, attrs: Record<string, unknown> = {}) {
  return DocNodeRegistry.create({
    type: ParagraphNode.nodeType,
    content: [{ type: TextNode.nodeType, text, attrs } as never],
  });
}

function createManager() {
  const shape = jest.fn(({ text }: { text: string }) => ({
    glyphs: [],
    clusters:
      text === ' '
        ? [{ textStart: 0, textEnd: 1, glyphStart: 0, glyphEnd: 0 }]
        : Array.from(text).map((char, index) => ({
            textStart: index,
            textEnd: index + char.length,
            glyphStart: 0,
            glyphEnd: 0,
          })),
    caretStops: Array.from({ length: text.length + 1 }, (_, index) => ({ textOffset: index, x: index * 10 })),
    width: text.length * 10,
    height: 12,
  }));
  const inlineStyles = new RichTextInlineStyleRegistry();
  inlineStyles.register({
    key: 'test.foregroundColor',
    read(input) {
      const style = input.attrs['textStyle'];
      if (!style || typeof style !== 'object') return void 0;
      const color = (style as Record<string, unknown>)['color'];
      return typeof color === 'string' ? { foregroundColor: color } : void 0;
    },
  });
  const manager = new BlockManager(
    { shape } as never,
    inlineStyles,
    new RichTextRunRenderRegistry(),
    new RichTextLineBoxRegistry(),
    '16px sans-serif',
  );
  return { manager, shape };
}

describe('BlockManager', () => {
  it.each(['\u00a0', '\u202f', '\u2060'])('DOC-058 keeps words connected by nonbreaking glue %s on the same fitting line', glue => {
    const { manager } = createManager();
    manager.add(DocNodeRegistry.create({ type: 'paragraph', content: [
      { type: 'text', text: 'AAAAAA BBBB' },
      { type: 'text', text: glue + 'CCCC', attrs: { textStyle: { color: 'red' } } },
    ] }));
    const lines = manager.calculateLayout(140);
    expect(lines.map(line => line.chars.map(char => char.char).join(''))).toEqual(['AAAAAA ', 'BBBB' + glue + 'CCCC']);
    expect(lines[1].chars[0].textNodeOffset).toBe(7);
    expect(lines[1].chars.at(-1)?.textNodeOffset).toBe(4);
  });
  it('DOC-021 keeps logical RTL offsets while placing Arabic, numbers and styled runs in visual order', () => {
    const { manager } = createManager();
    manager.add(
      DocNodeRegistry.create({
        type: 'paragraph',
        content: [
          { type: 'text', text: 'مرحبا ' },
          { type: 'text', text: '123 عالم', attrs: { textStyle: { color: 'red' } } },
        ],
      }),
    );
    const line = manager.calculateLayout(400)[0];
    expect(line.chars.map((char) => char.char).join('')).toBe('مرحبا 123 عالم');
    const placed = line.chars as Array<(typeof line.chars)[number] & { visualX?: number; bidiLevel?: number }>;
    expect(placed[0].visualX).toBe(130);
    expect(placed.at(-1)?.visualX).toBe(0);
    expect(placed.slice(6, 9).map((char) => char.visualX)).toEqual([50, 60, 70]);
    expect(placed[0].bidiLevel).toBe(1);
    expect(placed[6].bidiLevel).toBe(2);
    expect(placed.at(-1)?.textNodeOffset).toBe(7);
  });
  it('DOC-023 wraps at word boundaries across formatting runs and falls back for oversized words', () => {
    const { manager } = createManager();
    manager.add(
      DocNodeRegistry.create({
        type: 'paragraph',
        content: [
          { type: 'text', text: 'alphaa be' },
          { type: 'text', text: 'ta gamma', attrs: { textStyle: { color: 'red' } } },
        ],
      }),
    );
    expect(manager.calculateLayout(100).map((line) => line.chars.map((char) => char.char).join(''))).toEqual([
      'alphaa ',
      'beta gamma',
    ]);
    manager.clear();
    manager.add(paragraph('abcdefghijk'));
    expect(manager.calculateLayout(40).map((line) => line.chars.map((char) => char.char).join(''))).toEqual([
      'abcd',
      'efgh',
      'ijk',
    ]);
  });

  it('DOC-050 advances tabs to equal paragraph tab stops rather than one space', () => {
    const { manager } = createManager();
    manager.add(paragraph('A\tB'));
    manager.add(paragraph('AAAA\tB'));
    const lines = manager.calculateLayoutPerParagraph(200).map((lines) => lines[0]);
    const starts = lines.map((line) => line.chars.slice(0, -1).reduce((x, char) => x + char.width, 0));
    expect(starts).toEqual([80, 80]);
    expect(lines[0].chars.map((char) => char.char).join('')).toBe('A\tB');
  });
  it('measures paragraphs, wraps text, preserves styles, and resets state', () => {
    const { manager, shape } = createManager();
    manager.add(paragraph('ab,', { textStyle: { color: '#f00' } }));
    manager.add(paragraph(''));
    manager.add(DocNodeRegistry.create({ type: ParagraphNode.nodeType, content: [] }));
    manager.add(
      DocNodeRegistry.create({ type: ParagraphNode.nodeType, content: [{ type: TextNode.nodeType }] as never }),
    );
    manager.add(paragraph('invalid-color', { textStyle: { color: 123 } }));
    manager.add(paragraph('b'));
    manager.add(paragraph('undefinedAscent'));

    const lines = manager.calculateLayout(15);
    const perParagraph = manager.calculateLayoutPerParagraph(15);

    expect(manager.maxWidth).toBeGreaterThan(0);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0].chars[0]).toEqual(expect.objectContaining({ char: 'a', style: { foregroundColor: '#f00' } }));
    expect(perParagraph).toHaveLength(7);
    expect(perParagraph[1][0].chars[0]).toEqual(expect.objectContaining({ char: '', width: 0, height: 12 }));
    expect(perParagraph[2][0]).toEqual(expect.objectContaining({ chars: [], width: 0, height: 12, fontAscent: 12 }));
    expect(shape).toHaveBeenCalled();

    manager.clear();
    expect(manager.maxWidth).toBe(0);
    expect(manager.calculateLayout(10)).toEqual([]);
  });

  it('handles empty text node with undefined fontAscent from metrics', () => {
    const { manager, shape } = createManager();
    shape.mockReturnValue({
      glyphs: [],
      clusters: [{ textStart: 0, textEnd: 1, glyphStart: 0, glyphEnd: 0 }],
      caretStops: [
        { textOffset: 0, x: 0 },
        { textOffset: 1, x: 0 },
      ],
      width: 0,
      height: 12,
    });
    manager.add(paragraph(''));
    const perParagraph = manager.calculateLayoutPerParagraph(15);
    expect(perParagraph[0][0].fontAscent).toBe(12);
  });

  it('falls back to the whole string when Intl.Segmenter is unavailable', () => {
    const { manager } = createManager();
    const originalSegmenter = Intl.Segmenter;
    Object.defineProperty(Intl, 'Segmenter', { configurable: true, value: void 0 });

    try {
      manager.add(paragraph('abc'));
      const lines = manager.calculateLayoutPerParagraph(100);
      expect(lines[0][0].chars).toEqual([
        expect.objectContaining({ char: 'a', width: 10 }),
        expect.objectContaining({ char: 'b', width: 10 }),
        expect.objectContaining({ char: 'c', width: 10 }),
      ]);
    } finally {
      Object.defineProperty(Intl, 'Segmenter', { configurable: true, value: originalSegmenter });
    }
  });

  it('falls back to hardcoded defaults when default metric probing returns no chars', () => {
    const { manager, shape } = createManager();
    manager.add(DocNodeRegistry.create({ type: ParagraphNode.nodeType, content: [] }));
    shape.mockReturnValue({ glyphs: [], clusters: [], caretStops: [], width: 0, height: 0 });
    const segmenter = jest.spyOn(Intl.Segmenter.prototype, 'segment').mockReturnValue([] as never);
    let perParagraph;
    try {
      perParagraph = manager.calculateLayoutPerParagraph(10);
    } finally {
      segmenter.mockRestore();
    }
    expect(perParagraph[0][0]).toEqual(
      expect.objectContaining({
        width: 0,
        chars: [],
        height: 14,
        fontAscent: 14,
      }),
    );
  });
});

it('BUG-1468 keeps the opening book-title mark with the next fitting word', () => {
  const { manager } = createManager();
  manager.add(paragraph('表《目录》'));
  const lines = manager.calculateLayout(40);
  expect(lines.map(line => line.chars.map(c => c.char).join(''))).toEqual(['表','《目录》']);
});
it('BUG-1466 closing punctuation cannot overflow a fitting line by an entire character', () => {
  const { manager } = createManager();
  manager.add(paragraph('年度《目录》'));
  const lines = manager.calculateLayout(50);
  expect(lines.every(line => line.width <= 50)).toBe(true);
  expect(lines.at(-1)?.chars.map(c => c.char).join('')).toBe('《目录》');
});
