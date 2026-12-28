import { registerFormulaEngineDefaults, DependencyGraph } from '@searsuite/sear-domain-formula-engine-ts';
import { BaseFormulaProviders, BaseFormulaService, BaseFormulaGraphFactory } from '@searsuite/sear-assembly-base';
import { type Container, Scope } from '@searsuite/sear-foundation-di';
/** Each compilation borrows a fresh scratch graph; no read can mutate a host graph. */
export function registerBaseFormulaServices(environment: Container): void {
  registerFormulaEngineDefaults(environment);
  environment.register(BaseFormulaGraphFactory.graph, DependencyGraph, Scope.Prototype);
  environment.registerFactory(
    BaseFormulaGraphFactory.symbol,
    () => () => environment.resolve(BaseFormulaGraphFactory.graph),
  );
  environment.register(BaseFormulaProviders.symbol, BaseFormulaProviders, Scope.Singleton);
  environment.register(BaseFormulaService.symbol, BaseFormulaService, Scope.Singleton);
}
