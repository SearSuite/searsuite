import bidiFactory from 'bidi-js';
import { type RichTextChar } from '@searsuite/sear-domain-doc';

const bidi = bidiFactory();
// Fast-path detection only; ordering is resolved by the Unicode bidi algorithm.
const directionalText =
  /[\u0590-\u08ff\u200e\u200f\u202a-\u202e\u2066-\u2069\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1eeff}]/u;

/** Resolves paragraph-wide embedding levels without changing logical source order. */
export function resolveRichTextBidiLevels(chars: RichTextChar[]): RichTextChar[] {
  const text = chars.map((char) => (char.lineBreak ? '\u2028' : char.char)).join('');
  if (!directionalText.test(text)) return chars;
  const embedding = bidi.getEmbeddingLevels(text);
  let offset = 0;
  return chars.map((char) => {
    const level = embedding.levels[offset] ?? embedding.paragraphs[0]?.level ?? 0;
    const base =
      embedding.paragraphs.find((paragraph) => paragraph.start <= offset && paragraph.end >= offset)?.level ?? 0;
    offset += char.char.length;
    return { ...char, bidiLevel: level, bidiParagraphLevel: base };
  });
}

/** Places grapheme boxes in visual order after wrapping, retaining logical offsets. */
export function placeRichTextBidiLine(chars: RichTextChar[]): RichTextChar[] {
  if (!chars.some((char) => char.bidiLevel !== undefined)) return chars;
  const text = chars.map((char) => (char.lineBreak ? '\u2028' : char.char)).join('');
  if (!text.length) return chars;
  const base = chars[0]?.bidiParagraphLevel ?? 0;
  chars = chars.slice();
  for (let index = chars.length - 1; index >= 0; index--) {
    const char = chars[index];
    if (
      char.char &&
      !Array.from(char.char).every((value) =>
        ['WS', 'S', 'B', 'BN', 'LRI', 'RLI', 'FSI', 'PDI'].includes(bidi.getBidiCharTypeName(value)),
      )
    )
      break;
    chars[index] = { ...char, bidiLevel: base };
  }
  const levels = Uint8Array.from(chars.flatMap((char) => Array(char.char.length).fill(char.bidiLevel ?? 0)));
  const indices = bidi.getReorderedIndices(text, {
    levels,
    paragraphs: [{ start: 0, end: text.length - 1, level: chars[0]?.bidiParagraphLevel ?? 0 }],
  });
  const visualIndex = new Map(indices.map((logical, visual) => [logical, visual]));
  let offset = 0;
  const entries = chars
    .map((char, index) => {
      const position = visualIndex.get(offset) ?? offset;
      offset += char.char.length;
      return { char, index, position };
    })
    .sort((a, b) => a.position - b.position);
  const result = chars.slice();
  let x = 0;
  for (const entry of entries) {
    result[entry.index] = { ...entry.char, visualX: x };
    x += entry.char.width;
  }
  return result;
}
