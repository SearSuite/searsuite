import { type FormulaFunction } from '@searsuite/sear-domain-formula-engine';
import { registerFormulaFunctions } from '@searsuite/sear-domain-formula-engine-ts';
import { createBaseContributionPlugin, type BasePluginImplementation } from '@searsuite/sear-assembly-base';

/** Install deterministic scalar definitions through the same function registry used by Sheet. */
export function createBaseFormulaFunctionPlugin(...functions: readonly FormulaFunction[]): BasePluginImplementation {
  const key = 'BaseFunctions.' + functions.map((fn) => fn.name.toUpperCase()).join('.');
  return createBaseContributionPlugin(key, ({ container }) => {
    registerFormulaFunctions(container, functions);
  });
}
