import {
  IFormulaParser,
  IFormulaEvaluator,
  IAggregationCache,
  IDependencyGraph,
  IFunctionRegistry,
} from '@searsuite/sear-domain-formula-engine';

import { FormulaParser } from './FormulaParser';
import { FormulaEvaluator } from './FormulaEvaluator';
import { AggregationCache } from './AggregationCache';
import { DependencyGraph } from './DependencyGraph';
import { FunctionRegistry } from './functions';

import { type Container, Scope } from '@searsuite/sear-foundation-di';

/** Installs host-neutral engine defaults while preserving explicit per-editor or workbook bindings. */
export function registerFormulaEngineDefaults(container: Container, options: { graph?: boolean } = {}): void {
  if (!container.hasBinding(IFormulaParser.symbol))
    container.register(IFormulaParser.symbol, FormulaParser, Scope.Singleton);
  if (!container.hasBinding(IFunctionRegistry.symbol))
    container.register(IFunctionRegistry.symbol, FunctionRegistry, Scope.Singleton);
  if (!container.hasBinding(IAggregationCache.symbol))
    container.register(IAggregationCache.symbol, AggregationCache, Scope.Singleton);
  if (!container.hasBinding(IFormulaEvaluator.symbol))
    container.register(IFormulaEvaluator.symbol, FormulaEvaluator, Scope.Singleton);
  if (options.graph !== false && !container.hasBinding(IDependencyGraph.symbol))
    container.register(IDependencyGraph.symbol, DependencyGraph, Scope.Singleton);
}
