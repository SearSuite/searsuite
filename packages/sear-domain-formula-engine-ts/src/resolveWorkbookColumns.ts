import { FormulaErrorCode, FormulaNodeKind, type EvalContext, type FormulaAST } from '@searsuite/sear-domain-formula-engine';

/** Materializes a qualified whole-column reference against its current target sheet. */
export function resolveWorkbookColumns(ast: FormulaAST, context: EvalContext): FormulaAST {
  if (ast.kind !== FormulaNodeKind.WorkbookRange || !ast.wholeColumns) return ast;
  const shape = context.getWorkbookSheetShape?.(ast.sheetName);
  if (!shape || shape[0] < 1 || ast.start[1] < 0 || ast.end[1] >= shape[1]) {
    return { kind: FormulaNodeKind.Error, code: FormulaErrorCode.Reference };
  }
  const { wholeColumns, ...range } = ast;
  return { ...range, end: [shape[0] - 1, ast.end[1]] };
}
