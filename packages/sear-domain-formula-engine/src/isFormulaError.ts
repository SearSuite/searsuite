import { isFormulaError as hasFormulaErrorShape } from '@searsuite/sear-foundation-utils';
import { isFormulaErrorCode } from './isFormulaErrorCode';
import { type FormulaError } from './FormulaError';

/** Returns whether a formula value is an error value. */
export function isFormulaError(value: unknown): value is FormulaError {
  return hasFormulaErrorShape(value) && isFormulaErrorCode(value.code);
}
