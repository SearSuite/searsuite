import { BaseFieldRegistry } from './BaseFieldRegistry';
import { type BaseTable, type BaseSnapshot } from '@searsuite/sear-domain-base';

import {
  createFormulaCallMatcher,
  type FormulaAST,
  IFormulaEvaluator,
  IFormulaParser,
  IFunctionRegistry,
  type FormulaValue,
  type FormulaError,
  type EvalContext,
  FormulaErrorCode,
  createFormulaError,
  isFormulaError,
} from '@searsuite/sear-domain-formula-engine';
import { Injectable, Inject } from '@searsuite/sear-foundation-di';
import { BaseFormulaPlan, BaseFormulaGraphFactory } from './BaseFormulaPlan';
import type { BaseTableOTOperation } from '@searsuite/sear-domain-ot';
import type { BasePluginRuntime } from './BasePlugin';
import { BaseFormulaProviders } from './BaseFormulaProviders';
import { UnregisterBaseFormulaProviderCommand, UnregisterBaseFormulaFunctionCommand } from './BaseCommands';

interface TableProjection {
  table: BaseTable;
  readonly plan: BaseFormulaPlan;
  readonly records: Map<string, Map<number, BaseFormulaResult>>;
}

/** Scalar, blank or typed error produced by a formula field. */
export type BaseFormulaResult = string | number | boolean | null | FormulaError;

function scalar(value: FormulaValue): BaseFormulaResult {
  if (value === null || typeof value === 'boolean' || typeof value === 'string' || isFormulaError(value)) return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : createFormulaError(FormulaErrorCode.Number);
  if (!Array.isArray(value) && value.kind === 'text') return value.value;
  return createFormulaError(FormulaErrorCode.Value);
}

/** Editor-local projection: compile a schema once, evaluate only requested records. */
@Injectable()
export class BaseFormulaService {
  public static readonly symbol = Symbol.for('BaseFormulaService');
  readonly #fields: BaseFieldRegistry;
  readonly #providers: BaseFormulaProviders;
  readonly #parser: IFormulaParser;
  readonly #evaluator: IFormulaEvaluator;
  readonly #functions: IFunctionRegistry;
  readonly #createGraph: BaseFormulaGraphFactory;
  readonly #tables = new Map<string, TableProjection>();
  #unsubscribe: (() => void) | undefined;

  public constructor(
    @Inject(BaseFieldRegistry.symbol) fields: BaseFieldRegistry,
    @Inject(BaseFormulaProviders.symbol) providers: BaseFormulaProviders,
    @Inject(IFormulaParser.symbol) parser: IFormulaParser,
    @Inject(IFormulaEvaluator.symbol) evaluator: IFormulaEvaluator,
    @Inject(IFunctionRegistry.symbol) functions: IFunctionRegistry,
    @Inject(BaseFormulaGraphFactory.symbol) createGraph: BaseFormulaGraphFactory,
  ) {
    this.#fields = fields;
    this.#providers = providers;
    this.#parser = parser;
    this.#evaluator = evaluator;
    this.#functions = functions;
    this.#createGraph = createGraph;
  }

  public registerCommands(commands: BasePluginRuntime['commands']): void {
    commands.register(UnregisterBaseFormulaProviderCommand, (id) => this.#providers.unregister(id));
    commands.register(UnregisterBaseFormulaFunctionCommand, (id) => this.#functions.unregisterRegistration(id));
  }

  public mount(snapshot: BaseSnapshot): void {
    for (const [id, table] of Object.entries(snapshot.tables)) this.#rebuild(id, table);
    this.#unsubscribe = this.#functions.subscribe((names) => {
      const changed = createFormulaCallMatcher(names);
      for (const [id, projection] of this.#tables) {
        const columns = projection.plan.callsAny(changed);
        if (columns.length) this.#rebuild(id, projection.table, changed, columns);
      }
    });
  }

  public seal(runtime: BasePluginRuntime): void {
    const { commands } = runtime;
    this.#providers.seal(commands.isExecuting.bind(commands), (id) =>
      commands.run(UnregisterBaseFormulaProviderCommand, id),
    );
    this.#functions.enforceCommandBoundary(commands.isExecuting.bind(commands), (id) =>
      commands.run(UnregisterBaseFormulaFunctionCommand, id),
    );
  }

  public destroy(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
    this.#tables.clear();
  }

  #rebuild(id: string, table: BaseTable, changedNames?: (ast: FormulaAST) => boolean, changedColumns?: number[]): void {
    const previous = this.#tables.get(id);
    const plan = new BaseFormulaPlan(
      table,
      this.#parser,
      this.#functions,
      this.#createGraph,
      this.#fields,
      previous?.plan,
      changedNames,
    );
    const records = changedColumns && previous ? previous.records : new Map<string, Map<number, BaseFormulaResult>>();
    if (changedColumns) {
      const stale = plan.affected(changedColumns);
      for (const row of records.values()) for (const key of stale) row.delete(key);
    }
    this.#tables.set(id, { plan, table, records });
  }

  /** Called once the complete owner batch is visible, never on failed staging or a query. */
  public publish(snapshot: BaseSnapshot, operations: readonly BaseTableOTOperation[]): void {
    const rebuild = new Set<string>();
    for (const op of operations) {
      const tableId = op.p[1];
      if (!tableId) continue;
      if (op.action === 'table' || op.action === 'field') {
        rebuild.add(tableId);
        continue;
      }
      const entry = this.#tables.get(tableId);
      if (!entry) continue;
      if (op.action === 'record') entry.records.delete(op.p[3]);
      if (op.action === 'setValue' || op.action === 'setOption') {
        const row = entry.records.get(op.p[3]);
        const column = entry.plan.columns.get(op.p[5]);
        if (row && column !== undefined) for (const key of entry.plan.affected([column])) row.delete(key);
      }
    }
    for (const id of rebuild) {
      const table = snapshot.tables[id];
      if (table) this.#rebuild(id, table);
      else this.#tables.delete(id);
    }
    for (const [id, entry] of this.#tables) entry.table = snapshot.tables[id];
  }

  /** Resolve the requested dependency cone against a single committed record. */
  public read(tableId: string, recordId: string, fieldId: string): BaseFormulaResult {
    const override = this.#providers.firstDefined((provider) => provider({ tableId, recordId, fieldId }));
    if (override !== undefined) return override;
    const { plan, table, records } = this.#tables.get(tableId)!;
    const record = table.records[recordId];
    const col = plan.columns.get(fieldId)!;
    if (plan.cycles.has(col)) return createFormulaError(FormulaErrorCode.Calculation);
    let results = records.get(recordId);
    if (!results) {
      results = new Map();
      records.set(recordId, results);
    }
    if (results.has(col)) return results.get(col)!;
    const context: EvalContext = {
      isCellInBounds: (row, col) => row === 0 && col >= 0 && col < plan.ids.length,
      getCellValue: (_, col) => {
        const id = plan.ids[col];
        const field = table.fields[id];
        if (plan.expressions.has(col))
          return results.has(col) ? results.get(col)! : createFormulaError(FormulaErrorCode.Calculation);
        const definition = this.#fields.get(field.type);
        const value = record.values[id];
        if (value === undefined) return definition.missingFormulaValue?.() ?? null;
        return definition.toFormulaValue ? definition.toFormulaValue(field, value) : value;
      },
      iterateRange: () => [],
    };
    for (const key of plan.required(col, results)) {
      try {
        results.set(key, scalar(this.#evaluator.evaluate(plan.expressions.get(key)!.ast, context)));
      } catch {
        results.set(key, createFormulaError(FormulaErrorCode.Calculation));
      }
    }

    return results.get(col) ?? createFormulaError(FormulaErrorCode.Calculation);
  }
}
