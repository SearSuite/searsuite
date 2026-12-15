/**
 * TRUNC: Truncates a number toward zero to a specified number of digits.
 * Example: =TRUNC(-3.9) returns -3.
 */
import { type FormulaFunction, type FormulaValue } from '@searsuite/sear-domain-formula-engine';
import { isFormulaErrorValue, readScalar, valueError } from '../shared/mathUtils';
import { readArrayArgument } from '../../shared/arrayArgumentValues';
import { truncate } from '../shared/numberUtils';

export const TRUNC: FormulaFunction = {
  name: 'TRUNC',
  evaluate(args, context): FormulaValue {
    if (args.length < 1 || args.length > 2) return valueError();
    const rawValue = readArrayArgument(args[0]!, context, true);
    const rawDigits = !args[1] || args[1].kind === 'missing' ? 0 : readArrayArgument(args[1], context, true);
    if (isFormulaErrorValue(rawValue) || isFormulaErrorValue(rawDigits)) return isFormulaErrorValue(rawValue) ? rawValue : rawDigits;
    const calculate = (item: FormulaValue, digit: FormulaValue): FormulaValue => {
      const value = readScalar([{ kind: 'value', value: item }], 0, context);
      if (isFormulaErrorValue(value)) return value;
      const digits = readScalar([{ kind: 'value', value: digit }], 0, context, 0);
      if (isFormulaErrorValue(digits)) return digits;
      return truncate(value, Math.trunc(digits));
    };
    if (!Array.isArray(rawValue) && !Array.isArray(rawDigits)) return calculate(rawValue, rawDigits);
    const values = Array.isArray(rawValue) ? rawValue : [[rawValue]];
    const digits = Array.isArray(rawDigits) ? rawDigits : [[rawDigits]];
    return values.map((row, rowIndex) => (Array.isArray(row) ? row : [row]).map((item, columnIndex) => {
      const digitValues = digits[digits.length === 1 ? 0 : rowIndex] as FormulaValue[] | undefined;
      return calculate(item, digitValues?.[(digitValues.length === 1 ? 0 : columnIndex)] ?? 0);
    }));
  },
};
