import { numberArg } from '../lookup/lookupHelpers';
import {
  FormulaErrorCode,
  FormulaNodeKind,
  createFormulaError,
  isFormulaError,
  type EvalContext,
  type FormulaArg,
  type FormulaAST,
  type FormulaError,
  type ResolvedFormulaRange,
} from '@searsuite/sear-domain-formula-engine';
import { isTruthy, resolveFormulaRange } from './helpers';
import { resolveIndirectReference, resolveOffsetReference } from '../lookup/dynamicReferenceResolution';

export function resolveConditionalReference(
  arg: FormulaArg | undefined,
  context: EvalContext,
): ResolvedFormulaRange | FormulaError | undefined {
  if (!arg || arg.kind === 'missing') return undefined;
  if (arg.kind === 'expression') return resolveAstReference(arg.ast, context);
  if (arg.kind === 'value' && arg.sourceAst) return resolveAstReference(arg.sourceAst, context);
  return resolveFormulaRange(arg, context);
}

export function resolveUnionReferenceAreas(
  arg: FormulaArg | undefined,
  context: EvalContext,
): ResolvedFormulaRange[] | FormulaError | undefined {
  const ast = arg?.kind === 'expression' ? arg.ast : arg?.kind === 'value' ? arg.sourceAst : undefined;
  if (ast?.kind !== FormulaNodeKind.Tuple) return undefined;
  const areas: ResolvedFormulaRange[] = [];
  for (const item of ast.items) {
    const area = resolveConditionalReference({ kind: 'expression', ast: item }, context);
    if (!area) return createFormulaError(FormulaErrorCode.Value);
    if (isFormulaError(area)) return area;
    areas.push(area);
  }
  return areas;
}

function resolveAstReference(
  ast: FormulaAST,
  context: EvalContext,
): ResolvedFormulaRange | FormulaError | undefined {
  switch (ast.kind) {
    case FormulaNodeKind.Cell:
    case FormulaNodeKind.Range:
    case FormulaNodeKind.WorkbookCell:
    case FormulaNodeKind.WorkbookRange:
    case FormulaNodeKind.ColumnRange:
    case FormulaNodeKind.RowRange:
      return resolveFormulaRange(ast, context);
    case FormulaNodeKind.Binary: {
      if (ast.op !== ':') return undefined;
      const left = resolveAstReference(ast.left, context), right = resolveAstReference(ast.right, context);
      if (!left || !right) return createFormulaError(FormulaErrorCode.Value);
      if (isFormulaError(left)) return left;
      if (isFormulaError(right)) return right;
      if (left.source.kind !== right.source.kind ||
          ('sheetName' in left.source && 'sheetName' in right.source && left.source.sheetName !== right.source.sheetName))
        return createFormulaError(FormulaErrorCode.Reference);
      const range = { source: left.source, startRow: Math.min(left.startRow, right.startRow),
        startCol: Math.min(left.startCol, right.startCol), endRow: Math.max(left.endRow, right.endRow), endCol: Math.max(left.endCol, right.endCol) };
      context.registerDynamicDependency?.(range);
      return range;
    }
    case FormulaNodeKind.Call: {
      if (ast.name.toUpperCase() === 'IF' && ast.args.length >= 2 && ast.args.length <= 3) {
        const condition = context.evaluateFormula?.(ast.args[0]!) ?? createFormulaError(FormulaErrorCode.Value);
        if (Array.isArray(condition)) return undefined;
        const selected = isTruthy(condition);
        if (isFormulaError(selected)) return selected;
        const branch = selected ? ast.args[1] : ast.args[2];
        return branch ? resolveAstReference(branch, context) : undefined;
      }
      const args: FormulaArg[] = ast.args.map((argument) =>
        argument.kind === FormulaNodeKind.Missing ? { kind: 'missing' } : { kind: 'expression', ast: argument });
      if (ast.name.toUpperCase() === 'INDEX' && args.length >= 2 && args.length <= 3) {
        const base = resolveConditionalReference(args[0], context);
        if (!base || isFormulaError(base)) return base;
        const row = numberArg(args[1], context), column = args[2] ? numberArg(args[2], context) : 1;
        if (isFormulaError(row)) return row;
        if (isFormulaError(column)) return column;
        const r = Math.trunc(row), c = Math.trunc(column);
        if (r < 0 || c < 0 || r > base.endRow - base.startRow + 1 || c > base.endCol - base.startCol + 1)
          return createFormulaError(FormulaErrorCode.Reference);
        return { ...base, startRow: r === 0 ? base.startRow : base.startRow + r - 1,
          endRow: r === 0 ? base.endRow : base.startRow + r - 1,
          startCol: c === 0 ? base.startCol : base.startCol + c - 1,
          endCol: c === 0 ? base.endCol : base.startCol + c - 1 };
      }
      if (ast.name.toUpperCase() === 'INDIRECT') return resolveIndirectReference(args, context);
      if (ast.name.toUpperCase() === 'OFFSET') return resolveOffsetReference(args, context, resolveConditionalReference);
      return undefined;
    }
    default:
      return undefined;
  }
}
