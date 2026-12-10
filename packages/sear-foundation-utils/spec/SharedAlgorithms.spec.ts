import { SearError } from '@searsuite/sear-foundation-error';
import {
  escapeRegExp,
  gcd,
  isNonArrayObject,
  parseCellRef,
  parseSpreadsheetWildcard,
  quoteWorkbookSheetName,
  spreadsheetWildcardRegExpSource,
  toCellRef,
} from '../src';

describe('shared spreadsheet algorithms', () => {
  it.each(['A0', 'A01', 'A1suffix', ' A1', 'A1\n', 'A9007199254740992', 'AAAAAAAAAAAAAAAA1'])(
    'rejects invalid A1 reference %j',
    (reference) => expect(parseCellRef(reference)).toBeNull(),
  );

  it('formats only safely representable coordinates', () => {
    expect(toCellRef(1_048_575, 16_383, true, false)).toBe('XFD$1048576');
    expect(() => toCellRef(0, -1)).toThrow(SearError);
    expect(() => toCellRef(Number.MAX_SAFE_INTEGER, 0)).toThrow(SearError);
  });

  it('keeps significant spaces and escapes apostrophes in sheet names', () => {
    expect(quoteWorkbookSheetName('Sheet1')).toBe('Sheet1');
    expect(quoteWorkbookSheetName(" Bob's Sheet ")).toBe("' Bob''s Sheet '");
  });

  it('separates Excel wildcards from escaped literals', () => {
    expect(parseSpreadsheetWildcard('~**?~~x~')).toEqual([
      { kind: 'literal', value: '*' },
      { kind: 'many' },
      { kind: 'one' },
      { kind: 'literal', value: '~' },
      { kind: 'literal', value: 'x' },
      { kind: 'literal', value: '~' },
    ]);
    const expression = new RegExp(`^${spreadsheetWildcardRegExpSource('~?*?.')}$`, 'u');
    expect(expression.test('?\n😀.')).toBe(true);
    expect(expression.test('X\n😀.')).toBe(false);
    const literal = '[a-z] + (x)?';
    expect(new RegExp(`^${escapeRegExp(literal)}$`, 'u').test(literal)).toBe(true);
  });

  it('returns the non-negative GCD of safe integers', () => {
    expect(gcd(-24, 36)).toBe(12);
    expect(gcd(0, 0)).toBe(0);
    expect(() => gcd(Infinity, 1)).toThrow(SearError);
    expect(() => gcd(2.5, 1)).toThrow(SearError);
  });

  it('recognizes object records without changing caller validation', () => {
    expect(isNonArrayObject({ length: 0 })).toBe(true);
    expect(isNonArrayObject(Object.create(null))).toBe(true);
    expect(isNonArrayObject([])).toBe(false);
    expect(isNonArrayObject(null)).toBe(false);
  });
});
