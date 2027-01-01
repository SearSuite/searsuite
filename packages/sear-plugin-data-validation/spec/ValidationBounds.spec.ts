import { assertDataValidationRule } from '../src/DataValidationRule';
import { evaluateDataValidation } from '../src/evaluateDataValidation';

it.each(['between', 'notBetween'] as const)('BUG-1402 rejects reversed %s length comparisons', (operator) => {
  expect(() => assertDataValidationRule({
    id: 'length', endRow: 0, endColumn: 0, inputPolicy: 'reject',
    condition: { kind: 'text', textMode: 'length', operator, value: '8', secondValue: '2' },
  }, 0, 0, [1, 1])).toThrow(/lower bound/);
});
it('BUG-1409 accepts serial dates only through the last supported calendar day', () => {
  const check = (text: string) => evaluateDataValidation({ kind: 'date' }, text, { row: 0, column: 0 });
  expect(check('2958465')).toBe(true);
  expect(check('2958466')).toBe(false);
});
