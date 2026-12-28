import { type FormulaAST } from './FormulaAST';
import { FormulaNodeKind } from './FormulaNodeKind';

/** Returns whether any function call in the expression satisfies the predicate. */
export function containsFormulaCall(ast: FormulaAST, matches: (name: string) => boolean): boolean {
  const visit = (node: FormulaAST): boolean => containsFormulaCall(node, matches);
  switch (ast.kind) {
    case FormulaNodeKind.Call:
      return matches(ast.name) || ast.args.some(visit);
    case FormulaNodeKind.Invoke:
      return visit(ast.callee) || ast.args.some(visit);
    case FormulaNodeKind.Array:
      return ast.rows.some((row) => row.some(visit));
    case FormulaNodeKind.Tuple:
      return ast.items.some(visit);
    case FormulaNodeKind.Binary:
    case FormulaNodeKind.Intersection:
      return visit(ast.left) || visit(ast.right);
    case FormulaNodeKind.Unary:
      return visit(ast.operand);
    default:
      return false;
  }
}
