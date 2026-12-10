/** One word or separator interval in UTF-16 source offsets. */
export interface TextWordRange {
  readonly start: number;
  readonly end: number;
  readonly word: boolean;
}

/** Segments a logical text flow independently from its formatting runs. */
export function segmentTextWords(text: string): readonly TextWordRange[] {
  const Segmenter = (
    Intl as typeof Intl & {
      Segmenter?: new (locale: string | undefined, options: { granularity: 'word' }) => {
        segment(text: string): Iterable<{ index: number; segment: string; isWordLike?: boolean }>;
      };
    }
  ).Segmenter;
  if (Segmenter) {
    return Array.from(new Segmenter(undefined, { granularity: 'word' }).segment(text), (part) => ({
      start: part.index,
      end: part.index + part.segment.length,
      word: part.isWordLike ?? /\S/u.test(part.segment),
    }));
  }
  return Array.from(text.matchAll(/\S+|\s+/gu), (part) => ({
    start: part.index!,
    end: part.index! + part[0].length,
    word: /\S/u.test(part[0]),
  }));
}
