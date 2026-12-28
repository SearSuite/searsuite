import type { FormulaAST } from './FormulaAST';
import { containsFormulaCall } from './containsFormulaCall';

/** Match registry notifications against parsed calls, including unresolved names and lazy branches. */
export function createFormulaCallMatcher(names: readonly string[]): (ast: FormulaAST) => boolean {
  const changed = new Set(names.map((name) => name.toUpperCase()));
  return (ast) => containsFormulaCall(ast, (name) => changed.has(name.toUpperCase()));
}
