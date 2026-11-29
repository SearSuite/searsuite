/** A literal or wildcard in an Excel-style text pattern. */
export type SpreadsheetWildcardToken =
  | { kind: 'literal'; value: string }
  | { kind: 'one' }
  | { kind: 'many' };

/** Parses wildcards and tilde escapes, keeping regex flags and anchoring with the caller. */
export function parseSpreadsheetWildcard(pattern: string): SpreadsheetWildcardToken[] {
  const characters = Array.from(pattern);
  const tokens: SpreadsheetWildcardToken[] = [];
  for (let index = 0; index < characters.length; index += 1) {
    const character = characters[index]!;
    const next = characters[index + 1];
    if (character === '~' && (next === '*' || next === '?' || next === '~')) {
      tokens.push({ kind: 'literal', value: next });
      index += 1;
    } else if (character === '*') {
      tokens.push({ kind: 'many' });
    } else if (character === '?') {
      tokens.push({ kind: 'one' });
    } else {
      tokens.push({ kind: 'literal', value: character });
    }
  }
  return tokens;
}

/** Escapes text for use as a standalone literal in a regex pattern. */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Builds a regex pattern source that also lets wildcards match line breaks. */
export function spreadsheetWildcardRegExpSource(pattern: string): string {
  return parseSpreadsheetWildcard(pattern)
    .map((token) => {
      if (token.kind === 'one') return '[\\s\\S]';
      if (token.kind === 'many') return '[\\s\\S]*';
      return escapeRegExp(token.value);
    })
    .join('');
}
