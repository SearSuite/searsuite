import { quoteWorkbookSheetName } from '@searsuite/sear-foundation-utils';
import type { FormulaEditDraft } from './FormulaReferencePick';

/** Rebinds qualifiers in an unfinished expression without parsing or changing string literals. */
export function remapFormulaDraftSheets(
  draft: FormulaEditDraft,
  resolve: (name: string) => string | undefined,
): FormulaEditDraft {
  const changes: { start: number; end: number; length: number }[] = [];
  const text = draft.text.replace(
    /"(?:[^"]|"")*(?:"|$)|('(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!/g,
    (token: string, qualifier: string | undefined, start: number) => {
      if (!qualifier) return token;
      const name = qualifier.startsWith("'") ? qualifier.slice(1, -1).replace(/''/g, "'") : qualifier;
      const next = resolve(name);
      if (next === undefined || next === name) return token;
      const replacement = quoteWorkbookSheetName(next) + '!';
      changes.push({ start, end: start + token.length, length: replacement.length });
      return replacement;
    },
  );
  if (!changes.length) return draft;
  const translate = (offset: number): number => {
    let delta = 0;
    for (const change of changes) {
      if (offset <= change.start) break;
      if (offset < change.end) return delta + Math.min(offset, change.start + change.length);
      delta += change.length - (change.end - change.start);
    }
    return offset + delta;
  };
  return {
    ...draft,
    text,
    selectionStart: translate(draft.selectionStart),
    selectionEnd: translate(draft.selectionEnd),
    ...(draft.autoClosingParentheses ? { autoClosingParentheses: draft.autoClosingParentheses.map(translate) } : {}),
  };
}
