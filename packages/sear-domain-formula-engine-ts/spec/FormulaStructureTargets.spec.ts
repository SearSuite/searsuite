import { MatrixOTActionName } from '@searsuite/sear-domain-ot';
import { FormulaFormatter } from '../src/FormulaFormatter';
import { FormulaParser } from '../src/FormulaParser';

describe('structural reference target tracking', () => {
  const parser = new FormulaParser();
  const formatter = new FormulaFormatter();
  const insert = { type: MatrixOTActionName.RowInsert, index: 1, count: 1 } as const;
  const remove = { type: MatrixOTActionName.ColDelete, index: 1, count: 2 } as const;
  it.each([
    ['=A2-$A$2', '=A3-$A$3'],
    ['=SUM(A$2:$B3)', '=SUM(A$3:$B4)'],
    ['=SUM(1:3)', '=SUM(1:4)'],
    ['=SUM(A:C)', '=SUM(A:C)'],
    ['=SUM(Current!A2:A4)+Other!B2', '=SUM(Current!A3:A5)+Other!B2'],
    ['=Current!$A$2#', '=Current!$A$3#'],
  ])('preserves reference identity in %s', (formula, expected) => {
    const ast = parser.parse(formula);
    const shifted = parser.shiftReferences(ast, [insert], {
      trackTargets: true,
      isLocalSheet: (name: string) => name === 'Current',
    });
    expect(formatter.format(shifted)).toBe(expected);
    expect(formatter.format(ast)).toBe(formula);
  });

  it.each([
    ['=SUM(A:$D)', '=SUM(A:$B)'],
    ['=SUM($B:C)', '=SUM(#REF!)'],
    ['=SUM($B1:D1)', '=SUM($B1:B1)'],
    ['=SUM(2:4)', '=SUM(2:4)'],
    ['=$C1', '=#REF!'],
  ])('retains surviving columns in %s', (formula, expected) => {
    expect(formatter.format(parser.shiftReferences(parser.parse(formula), [remove], { trackTargets: true }))).toBe(expected);
  });
});

it('BUG-1363 keeps a reference interval intact when its members exchange positions', () => {
  const parser = new FormulaParser();
  const formatter = new FormulaFormatter();
  const ast = parser.parse('=SUM(A1:A3)+A1');
  const shifted = parser.shiftReferences(ast, [
    { type: MatrixOTActionName.RowMove, fromIndex: 0, toIndex: 1 },
    { type: MatrixOTActionName.RowMove, fromIndex: 1, toIndex: 2 },
  ], { trackTargets: true });
  expect(formatter.format(shifted)).toBe('=SUM(A1:A3)+A3');
  const columns = parser.shiftReferences(parser.parse('=SUM(A:C)'), [
    { type: MatrixOTActionName.ColMove, fromIndex: 2, toIndex: 1 },
  ]);
  expect(formatter.format(columns)).toBe('=SUM(A:C)');
});
