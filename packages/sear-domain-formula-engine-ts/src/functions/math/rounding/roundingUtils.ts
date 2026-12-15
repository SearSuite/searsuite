import { normalizeNearInteger } from '../shared/numericRounding';
import { type FormulaFunction, type FormulaValue } from '@searsuite/sear-domain-formula-engine';
import { isFormulaText } from '@searsuite/sear-foundation-utils';
import { numericDateText } from '../../shared/formulaNumericDateText';
import { readArrayArgument } from '../../shared/arrayArgumentValues';
import { readArg } from '../../shared/helpers';
import { isFormulaErrorValue, numberError, readScalar, valueError } from '../shared/mathUtils';

export function roundingFunction(name: string, operation: (value: number, digits: number) => number): FormulaFunction {
  return {
    name,
    evaluate(args, context): FormulaValue {
      if (args.length !== 2) return valueError();
      const rawValue = readArrayArgument(args[0]!, context, true);
      const rawDigits = args[1]?.kind === 'missing' ? 0 : readArrayArgument(args[1]!, context, true);
      if (isFormulaErrorValue(rawValue) || isFormulaErrorValue(rawDigits)) return isFormulaErrorValue(rawValue) ? rawValue : rawDigits;
      const calculate = (item: FormulaValue, digit: FormulaValue): FormulaValue => {
        const value = readScalar([{ kind: 'value', value: item }], 0, context);
        if (isFormulaErrorValue(value)) return value;
        const digits = readScalar([{ kind: 'value', value: digit }], 0, context, 0);
        if (isFormulaErrorValue(digits)) return digits;
        const result = operation(value, Math.trunc(digits));
        return Number.isFinite(result) ? result : numberError();
      };
      if (!Array.isArray(rawValue) && !Array.isArray(rawDigits)) return calculate(rawValue, rawDigits);
      const values = Array.isArray(rawValue) ? rawValue : [[rawValue]];
      const digits = Array.isArray(rawDigits) ? rawDigits : [[rawDigits]];
      return values.map((row, rowIndex) => (Array.isArray(row) ? row : [row]).map((item, columnIndex) => {
        const digitRow = digits.length === 1 ? 0 : rowIndex;
        const digitValues = digits[digitRow] as FormulaValue[] | undefined;
        const digit = digitValues?.[(digitValues.length === 1 ? 0 : columnIndex)] ?? 0;
        return calculate(item, digit);
      }));
    },
  };
}

export function roundingMultipleFunction(
  name: string,
  operation: (number: number, significance: number, mode: number) => number,
  hasMode: boolean,
): FormulaFunction {
  return {
    name,
    evaluate(args, context): FormulaValue {
      if (args.length < 1 || args.length > (hasMode ? 3 : 2)) return valueError();
      const input = readArg(args[0]!, context);
      const text = isFormulaText(input) ? input.value : input;
      if (typeof text === 'string' && !Number.isFinite(Number(text)) &&
        numericDateText(input, context) !== undefined) return valueError();
      const number = readScalar(args, 0, context);
      if (isFormulaErrorValue(number)) return number;
      const significance = readScalar(args, 1, context, 1);
      if (isFormulaErrorValue(significance)) return significance;
      if (significance === 0) return 0;
      const mode = hasMode ? readScalar(args, 2, context, 0) : 0;
      if (isFormulaErrorValue(mode)) return mode;
      const quotient = number / Math.abs(significance);
      if (Number.isFinite(quotient) && quotient !== 0 &&
        normalizeNearInteger(quotient) !== quotient) return number;
      const result = operation(number, significance, mode);
      return Number.isFinite(result) ? result : numberError();
    },
  };
}

export function doubleFactorial(value: number): number | ReturnType<typeof numberError> {
  if (!Number.isFinite(value) || value < 0) return numberError();
  let result = 1;
  for (let current = Math.trunc(value); current > 1; current -= 2) {
    result *= current;
    if (!Number.isFinite(result)) return numberError();
  }
  return result;
}
