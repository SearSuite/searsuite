import {
  type EvalContext,
  type FormulaArg,
  type FormulaValue,
  FormulaErrorCode,
  createFormulaError,
} from '@searsuite/sear-domain-formula-engine';
import { readArrayArgument } from './arrayArgumentValues';

/** Evaluates each broadcast criterion while preserving scalar reference semantics. */
export function liftCriteriaArrays(
  args: FormulaArg[],
  indices: number[],
  context: EvalContext,
  evaluateScalar: (args: FormulaArg[]) => FormulaValue,
): FormulaValue | undefined {
  const arrays = indices.map((index) => ({ index, value: readArrayArgument(args[index]!, context) }))
    .filter((entry): entry is { index: number; value: FormulaValue[] } => Array.isArray(entry.value));
  if (arrays.length === 0) return undefined;
  const matrices = arrays.map(({ index, value }) => ({
    index,
    rows: value.map((row) => Array.isArray(row) ? row : [row]),
  }));
  const height = Math.max(...matrices.map(({ rows }) => rows.length));
  const width = Math.max(...matrices.flatMap(({ rows }) => rows.map((row) => row.length)));
  if (height === 0 || width === 0) return createFormulaError(FormulaErrorCode.Calculation);
  return Array.from({ length: height }, (_, row) => Array.from({ length: width }, (_, col) => {
    const scalarArgs = args.slice();
    for (const matrix of matrices) {
      const sourceRow = matrix.rows[matrix.rows.length === 1 ? 0 : row];
      const value = sourceRow?.[sourceRow.length === 1 ? 0 : col];
      if (value === undefined) return createFormulaError(FormulaErrorCode.NotAvailable);
      scalarArgs[matrix.index] = { kind: 'value', value };
    }
    return evaluateScalar(scalarArgs);
  }));
}
