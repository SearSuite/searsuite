/**
 * FACT: Returns the factorial of a nonnegative integer.
 * Example: =FACT(5) returns 120.
 */
import { type FormulaFunction } from '@searsuite/sear-domain-formula-engine';
import { evaluateUnaryNumeric } from '../shared/mathUtils';
import { factorial } from '../shared/numericAlgorithms';
import { numberError } from '../shared/mathUtils';

export const FACT = evaluateUnaryNumeric(
  'FACT',
  (value) => factorial(Math.floor(value)) ?? numberError(),
  1,
  1,
) satisfies FormulaFunction;
