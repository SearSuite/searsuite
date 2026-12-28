import { IFunctionRegistry, type FormulaFunction } from '@searsuite/sear-domain-formula-engine';
import type { Container } from '@searsuite/sear-foundation-di';

/** Hosts contribute a single ordered batch to their own engine and receive one tokenized disposer. */
export function registerFormulaFunctions(container: Container, functions: readonly FormulaFunction[]): () => void {
  return container.resolve<IFunctionRegistry>(IFunctionRegistry.symbol).registerMany(functions);
}
