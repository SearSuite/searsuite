/**
 * LCM: Returns the least common multiple of numeric values.
 * Example: =LCM(4,6) returns 12.
 */
import { FormulaNodeKind, type FormulaFunction, type FormulaValue } from '@searsuite/sear-domain-formula-engine';
import { gcd, isFormulaText } from '@searsuite/sear-foundation-utils';
import { resolveConditionalReference } from '../../shared/conditionalReference';
import { numericDateText } from '../../shared/formulaNumericDateText';
import { readArg } from '../../shared/helpers';
import { collectReferenceCells, flatten, isFormulaErrorValue, isRangeCell, numericValue, numberError, valueError } from '../shared/mathUtils';

export const LCM: FormulaFunction = {
  name: 'LCM',
  evaluate(args, context): FormulaValue {
    if (args.length < 1) return valueError();
    const values: number[] = [];
    for (const arg of args) {
      const reference = resolveConditionalReference(arg, context);
      if (isFormulaErrorValue(reference)) return reference;
      if (!reference && (arg.kind === 'expression' ||
        arg.kind === 'value' && arg.sourceAst?.kind === FormulaNodeKind.Call) &&
        readArg(arg, context) === false) return valueError();
      const entries = collectReferenceCells(arg, context, reference);
      if (isFormulaErrorValue(entries)) return entries;
      for (const entry of entries) {
        if (isRangeCell(entry)) {
          const text = isFormulaText(entry.value) ? entry.value.value : entry.value;
          if (entry.source === 'empty' || typeof text === 'string' || typeof text === 'boolean') continue;
        }
        for (const value of flatten(isRangeCell(entry) ? entry.value : entry)) {
          if (value === '' || (isFormulaText(value) && value.value === '')) return valueError();
          const numeric = numericValue(value);
          const converted = isFormulaErrorValue(numeric) ? numericDateText(value, context) ?? numeric : numeric;
          if (isFormulaErrorValue(converted)) return converted;
          values.push(converted);
        }
      }
    }
    let result = BigInt(1);
    for (const value of values) {
      const integer = Math.trunc(value);
      if (!Number.isSafeInteger(integer) || value < 0) return numberError();
      const factor = BigInt(integer);
      if (integer === 0) {
        result = factor;
        continue;
      }
      // The remainder fits the GCD helper even when the accumulated LCM is larger than a safe integer.
      const divisor = gcd(Number(result % factor), integer);
      result = (result / BigInt(divisor)) * factor;
      if (!Number.isFinite(Number(result))) return numberError();
    }
    return Number(result);
  },
};
