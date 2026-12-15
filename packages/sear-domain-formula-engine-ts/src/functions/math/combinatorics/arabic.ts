/**
 * ARABIC: Converts a Roman numeral text value to an Arabic number.
 * Example: =ARABIC("MCMXCIX") returns 1999.
 */
import { type FormulaFunction, type FormulaValue } from '@searsuite/sear-domain-formula-engine';
import { isFormulaErrorValue, readText, valueError } from '../shared/mathUtils';
import { isBlankScalarInput } from '../../shared/blankScalarInput';
import { romanValue } from './combinatoricsUtils';

export const ARABIC: FormulaFunction = {
  name: 'ARABIC',
  evaluate(args, context): FormulaValue {
    if (args.length !== 1) return valueError();
    if (isBlankScalarInput(args[0]!, context)) return 0;
    const text = readText(args, 0, context);
    if (isFormulaErrorValue(text)) return text;
    const trimmed = text.trim();
    const negative = trimmed.startsWith('-');
    const normalized = (negative ? trimmed.slice(1) : trimmed).toUpperCase();
    if (normalized === '') return 0;
    if (!/^[IVXLCDM]+$/.test(normalized)) return valueError();
    let total = 0;
    for (let index = 0; index < normalized.length; index++) {
      const current = romanValue(normalized[index] ?? '');
      const next = romanValue(normalized[index + 1] ?? '');
      if (current < next && !(
        (current === 1 && (next === 5 || next === 10)) ||
        (current === 10 && (next === 50 || next === 100 || next === 1000)) ||
        (current === 100 && (next === 500 || next === 1000)) ||
        // WPS accepts the historical/non-canonical X before M form.
        (current === 10 && next === 1000)
      )) return valueError();
      total += current < next ? -current : current;
    }
    return total > 0 && total <= 3999 ? (negative ? -total : total) : valueError();
  },
};
