import { segmentTextWords, type TextWordRange } from '@searsuite/sear-domain-doc';

/** Joins lexical segments across nonbreaking glue for layout without changing word navigation. */
export function segmentRichTextForWrapping(text: string): readonly TextWordRange[] {
  const result: TextWordRange[] = [];
  const glue = /[\u00a0\u202f\u2060\ufeff]/u;
  for (const segment of segmentTextWords(text)) {
    const previous = result.at(-1);
    const left = text[segment.start - 1] ?? '', right = text[segment.start] ?? '';
    // Opening marks stay with their next word. A closing mark must also fit in the same line.
    if (previous && (glue.test(right) || glue.test(left) ||
        (/[\p{Ps}\p{Pi}]/u.test(left) && !/\s/u.test(right)) ||
        (/[\p{Pe}\p{Pf}，。！？：；、]/u.test(right) && !/\s/u.test(left)))) {
      result[result.length - 1] = { start: previous.start, end: segment.end, word: true };
    } else result.push(segment);
  }
  return result;
}
