import { segmentTextWords, type TextWordRange } from '@searsuite/sear-domain-doc';

/** Joins lexical segments across nonbreaking glue for layout without changing word navigation. */
export function segmentRichTextForWrapping(text: string): readonly TextWordRange[] {
  const result: TextWordRange[] = [];
  const glue = /[\u00a0\u202f\u2060\ufeff]/u;
  for (const segment of segmentTextWords(text)) {
    const previous = result.at(-1);
    if (previous && (glue.test(text[segment.start] ?? '') || glue.test(text[segment.start - 1] ?? ''))) {
      result[result.length - 1] = { start: previous.start, end: segment.end, word: true };
    } else result.push(segment);
  }
  return result;
}
