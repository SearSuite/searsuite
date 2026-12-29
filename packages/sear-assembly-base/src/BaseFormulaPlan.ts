import type { BaseFieldRegistry } from './BaseFieldRegistry';
import { type BaseTable } from '@searsuite/sear-domain-base';
import {
  type FormulaAST,
  FormulaErrorCode,
  FormulaNodeKind,
  type IFormulaParser,
  type IFunctionRegistry,
  type IDependencyGraph,
  scheduleFormulaChanges,
  processReadyFormulas,
} from '@searsuite/sear-domain-formula-engine';
import { bindBaseFormula } from './bindBaseFormula';

/** The injected factory creates an isolated, short-lived graph for each field layout. */
export namespace BaseFormulaGraphFactory {
  /** Resolves the editor-local graph factory. */
  export const symbol = Symbol.for('BaseFormulaGraphFactory');
  /** Identifies the graph implementation used by the factory. */
  export const graph = Symbol.for('BaseFormulaGraphFactory.graph');
}
/** Creates a dependency graph for a field layout. */
export type BaseFormulaGraphFactory = () => IDependencyGraph;

interface Expression {
  readonly source: string;
  readonly ast: FormulaAST;
  readonly unbound: FormulaAST;
}

/** A stable field index, independent of physical table, record and view order. */
export class BaseFormulaPlan {
  readonly columns: ReadonlyMap<string, number>;
  readonly ids: readonly string[];
  readonly expressions = new Map<number, Expression>();
  readonly cycles = new Set<number>();
  readonly #rank = new Map<number, number>();
  readonly #inputs = new Map<number, readonly number[]>();
  readonly #dependents = new Map<number, readonly number[]>();
  public constructor(
    table: BaseTable,
    parser: IFormulaParser,
    functions: IFunctionRegistry,
    makeGraph: BaseFormulaGraphFactory,
    fields: BaseFieldRegistry,
    previous?: BaseFormulaPlan,
    changedNames?: (ast: FormulaAST) => boolean,
  ) {
    // Reuse virtual addresses on reorders. Rebind when the ID inventory changes.
    const reuse =
      previous &&
      previous.ids.length === table.fieldOrder.length &&
      table.fieldOrder.every((id) => previous.columns.has(id));
    this.ids = reuse ? previous.ids : [...table.fieldOrder];
    this.columns = reuse ? previous.columns : new Map(this.ids.map((id, col) => [id, col]));
    const graph = makeGraph();
    for (const [id, col] of this.columns) {
      const field = table.fields[id];
      const source = fields.get(field.type).expression?.(field);
      if (source === undefined) continue;
      const old = reuse ? previous.expressions.get(col) : undefined;
      const expression =
        old && old.source === source && !changedNames?.(old.unbound) ? old : this.#compile(source, parser, functions);
      this.expressions.set(col, expression);
      // The first virtual row uses the zero-based field slot as its cell key.
      const dependencies = parser.extractDependencies(expression.ast);
      graph.updateCell(col, dependencies);
      this.#inputs.set(
        col,
        dependencies.flatMap((dep) => (dep.kind === FormulaNodeKind.Cell ? [dep.col] : [])),
      );
    }
    for (const col of this.columns.values()) this.#dependents.set(col, graph.getDependents(col));
    scheduleFormulaChanges(graph, [...this.expressions.keys()], (keys) => {
      for (const key of keys) this.cycles.add(key);
    });
    const viewport = new Set<number>();
    while (graph.pendingCount) {
      const progressed = processReadyFormulas(graph, viewport, this.expressions.size, (keys) => {
        for (const key of keys) this.#rank.set(key, this.#rank.size);
      });
      if (!progressed) break;
    }
  }

  #compile(source: string, parser: IFormulaParser, functions: IFunctionRegistry): Expression {
    try {
      const unbound = parser.parse(source);
      return { source, unbound, ast: bindBaseFormula(unbound, this.columns, functions) };
    } catch {
      const error = { kind: FormulaNodeKind.Error, code: FormulaErrorCode.Value } as const;
      return { source, ast: error, unbound: error };
    }
  }

  /** Resolve only ancestors of the requested output, retaining the shared topological order. */
  public required(col: number, known: ReadonlyMap<number, unknown>): number[] {
    const needed = new Set<number>();
    const stack = [col];
    while (stack.length) {
      const id = stack.pop()!;
      if (needed.has(id) || known.has(id) || this.cycles.has(id) || !this.expressions.has(id)) continue;
      needed.add(id);
      for (const input of this.#inputs.get(id) ?? []) stack.push(input);
    }
    return [...needed].sort((a, b) => this.#rank.get(a)! - this.#rank.get(b)!);
  }

  public affected(changed: Iterable<number>): Set<number> {
    const affected = new Set(changed);
    for (const id of affected) for (const child of this.#dependents.get(id) ?? []) affected.add(child);
    return affected;
  }

  public callsAny(matches: (ast: FormulaAST) => boolean): number[] {
    return [...this.expressions].filter(([, expression]) => matches(expression.unbound)).map(([key]) => key);
  }
}
