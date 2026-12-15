/** @jest-environment node */
import { FormulaErrorCode, type EvalContext } from '@searsuite/sear-domain-formula-engine';
import { formatSpreadsheetNumber, parseNumberValue } from '@searsuite/sear-domain-format';
import { evaluateCategoryFormula as evaluate } from './FormulaCategoryTestUtils';
import { FormulaParser } from '../src/FormulaParser';
import { FormulaFormatter } from '../src/FormulaFormatter';

const num = { kind: 'error', code: FormulaErrorCode.Number };

describe('reported formula regressions', () => {
  it.each([
    ['01', '=SORT({3,1,2})', [[1,2,3]]],
    ['02', '=UNIQUE({1,2,1})', [[1,2]]],
    ['05', '=TRUE>"a"', false],
    ['09 IF', '=IF(TRUE,,2)', 0],
    ['09 MAX', '=MAX(5,,3)', 5],
    ['09 MIN', '=MIN(5,,3)', 0],
    ['09 ROUND', '=ROUND(2.5,)', 3],
    ['09 MOD', '=MOD(5,)', { kind: 'error', code: FormulaErrorCode.DivisionByZero }],
    ['10', '=1e309', num],
    ['13', '=NUMBERVALUE("1,5",".",",")', 15],
    ['14 General', '=TEXT(1234.567,"General")', '1234.567'],
    ['14 text', '=TEXT("abc","@-x")', 'abc-x'],
    ['14 numeric text', '=TEXT(5,"0 @")', '5 5'],
    ['15', '=COUNTIF({0.1,0.2,0.3},">10%")', 2],
    ['20', '=MATCH(TRUE,{1,2,3},1)', 3],
    ['23', '=VALUE("1 1/2")', 1.5],
    ['26', '=SUM(IF({1,2,3}>1,{10,20,30},0))', 50],
    ['27', '={1,2}*{3;4}', [[3,6],[4,8]]],
    ['28 ROUND', '=ROUND({1.5,2.5},0)', [[2,3]]],
    ['28 POWER', '=POWER({2,3},2)', [[4,9]]],
    ['28 TRUNC', '=TRUNC({1.9,2.9})', [[1,2]]],
    ['28 MROUND', '=MROUND({10,11},3)', [[9,12]]],
    ['30', '=CHOOSE({1,2},{10,20},{30,40})', [[10,40]]],
    ['31', '=ISBLANK({1,2})', [[false,false]]],
    ['32', '=TEXT(0.5,"[mm]")', '720'],
    ['33', '=TEXT(1,"0!.0")', '1.0'],
    ['35', '=ARABIC("-MMXI")', -2011],
    ['35 lowercase', '=ARABIC("iv")', 4],
    ['50', '=ISERROR(#GETTING_DATA)', true],
    ['52', '=TEXT(0.4,"% of total")', '40% of total'],
    ['54', '=TEXT(1234.5,"#,##0.00[$USD]")', '1,234.50USD'],
    ['56 determinant', '=MDETERM({1e308,0;0,1e308})', num],
    ['56 inverse', '=MINVERSE(1e-323)', num],
    ['76', '=DATEVALUE("May 22, 2011")', 40685],
    ['90', '=求和(1,2)', { kind: 'error', code: FormulaErrorCode.Name }],
    ['100', '={5;6;7}+{10;20}', [[15],[26],[{kind:'error',code:FormulaErrorCode.NotAvailable}]]],
  ] as const)('report %s: %s', (_id, formula, expected) => {
    expect(evaluate(formula)).toEqual(expected);
  });

  it('06 rejects nested array constants while accepting a rectangular constant', () => {
    const parser = new FormulaParser();
    expect(() => parser.parse('={{1,2};{3,4}}')).toThrow('Nested array constants');
    expect(evaluate('=SUM({1,2;3,4})')).toBe(10);
  });

  it('11 intersects parenthesized references in both operand orders', () => {
    const cells = { '0,0':1, '1,0':3, '0,1':10, '1,1':20 };
    expect(evaluate('=SUM(A1:B2 (A1:A2))', cells)).toBe(4);
    expect(evaluate('=SUM((A1:A2) (A1:B2))', cells)).toBe(4);
  });

  it('25 counts matching records when DCOUNT omits the field', () => {
    const cells = {
      '0,0': 'Name', '0,1': 'Age', '1,0': 'Ann', '1,1': 28,
      '2,0': 'Bea', '2,1': 18, '3,0': 'Cal', '3,1': 35,
      '6,0': 'Age', '7,0': '>20',
    };
    expect(evaluate('=DCOUNT(A1:B4,,A7:A8)', cells)).toBe(2);
    expect(evaluate('=DCOUNT(A1:B4,"Age",A7:A8)', cells)).toBe(2);
  });

  it('45 agrees on currency and embedded spaces in formatted numbers', () => {
    expect(parseNumberValue('$5')).toBe(5);
    expect(evaluate('=VALUE("$5")')).toBe(5);
    expect(parseNumberValue(' 1 234 ')).toBeNull();
    expect(evaluate('=VALUE(" 1 234 ")')).toEqual({ kind: 'error', code: FormulaErrorCode.Value });
    expect(evaluate('=NUMBERVALUE(" 1 234 ")')).toBe(1234);
    expect(parseNumberValue('1 234,5', ',', ' ')).toBe(1234.5);
  });

  it('49 handles a host that omits the workbook sheet manifest', () => {
    const metadata = { readWorkbook: () => ({ currentSheetId: 'sheet-1' }) } as NonNullable<EvalContext['metadata']>;
    expect(evaluate('=INFO("numfile")', {}, { metadata })).toBe(1);
    expect(evaluate('=SHEETS()', {}, { metadata })).toBe(1);
    expect(evaluate('=SHEET()', {}, { metadata })).toEqual({ kind: 'error', code: FormulaErrorCode.NotAvailable });
  });

  it('47/48 accepts escaped and Unicode workbook sheet names', () => {
    expect(evaluate("='It''s'!A1", { "It's:0,0":42 })).toBe(42);
    expect(evaluate('=数据表!A1', { '数据表:0,0':42 })).toBe(42);
  });

  it('57/58 preserves unary grouping and implicit intersection when formatting', () => {
    const parser = new FormulaParser(), formatter = new FormulaFormatter();
    expect(evaluate(formatter.format(parser.parse('=-(5^2)')))).toBe(-25);
    expect(formatter.format(parser.parse('=@A1:A5'))).toBe('=@A1:A5');
  });

  it('59 resolves reference-returning functions at either range endpoint', () => {
    const cells = { '0,0':1, '1,0':2, '2,0':3, '0,1':10, '1,1':20, '2,1':30 };
    const registerDynamicDependency = jest.fn();
    expect(evaluate('=SUM(A1:INDEX(B:B,2))', cells, { registerDynamicDependency })).toBe(33);
    expect(registerDynamicDependency).toHaveBeenCalledWith(expect.objectContaining({ startRow: 0, startCol: 0, endRow: 1, endCol: 1 }));
    expect(evaluate('=SUM(A1:OFFSET(A1,2,1))', cells)).toBe(66);
    expect(evaluate('=SUM(INDEX(A:A,1):INDEX(A:A,3))', cells)).toBe(6);
    expect(evaluate('=A1:INDEX(B:B,2)', cells)).toEqual([[1,10],[2,20]]);
  });

  it('67/99 falls back safely for unmatched conditional and overflowing date displays', () => {
    expect(formatSpreadsheetNumber(-5, '[>0]"pos"')).toBe('-5');
    expect(formatSpreadsheetNumber(2958466, 'yyyy-mm-dd')).toBe('2958466');
  });

  it('86 sorts mixed numeric, text and logical keys regardless of orientation', () => {
    const cells = { '0,0': 3, '1,0': 'a', '2,0': true, '3,0': 1 };
    expect(evaluate('=SORTBY(A1:A4,A1:A4)', cells)).toEqual([[1], [3], ['a'], [true]]);
    expect(evaluate('=SORTBY({3,"a",TRUE,1},{3,"a",TRUE,1})')).toEqual([[1, 3, 'a', true]]);
  });

  it('91 allows whitespace around both sides of a range operator', () => {
    const cells = { '0,0': 1, '1,0': 0, '2,0': 1 };
    expect(evaluate('=SUM(A1 : A3)', cells)).toBe(2);
    expect(evaluate('=A1 : A3', cells)).toEqual([[1], [0], [1]]);
    expect(evaluate('=(A1 : A3)', cells)).toEqual([[1], [0], [1]]);
  });
});
