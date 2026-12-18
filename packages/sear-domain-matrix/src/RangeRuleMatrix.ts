import type { CSRMatrixData } from '@searsuite/sear-foundation-common';
import { CSRMatrix } from './CSRMatrix';

/** Rectangular rule stored at its top-left anchor. */
export interface RangeRule {
  readonly endRow: number;
  readonly endColumn: number;
}

/** Persisted rule and its anchor. */
export interface PositionedRangeRule<Rule> {
  readonly row: number;
  readonly column: number;
  readonly rule: Rule;
}

const rangeIndexes = new WeakMap<object, PositionedRangeRule<RangeRule>[]>();
const trackedIndexes = new WeakSet<object>();

/** Sparse anchor matrix with shared range indexing and feature-owned rule validation. */
export abstract class RangeRuleMatrix<Rule extends RangeRule> extends CSRMatrix<Rule[] | null> {
  protected abstract validateRule(rule: Rule, row: number, column: number, shape: number[]): void;
  protected abstract copyRule(rule: Rule): Rule;

  protected constructor(data: Readonly<CSRMatrixData<Rule[] | null>>, shape: [number, number]) {
    super(undefined, shape);
    if (!data.data.length) return;
    for (let row = 0; row < Math.min(shape[0], data.indices.length - 1); row++) {
      for (let index = data.indices[row] ?? 0; index < (data.indices[row + 1] ?? 0); index++) {
        const column = data.indptr[index];
        const rules = data.data[index];
        if (column !== undefined && rules) this.setItem(row, column, rules);
      }
    }
  }
  /** Validates and copies the rules at a single anchor. */
  public setItem(row: number, column: number, rules: Rule[] | null): this {
    if (!rules?.length) {
      this.removeItem(row, column);
      return this;
    }
    rules.forEach((rule) => this.validateRule(rule, row, column, this.shape));
    return super.addItem(
      row,
      column,
      rules.map((rule) => this.copyRule(rule)),
    );
  }
  public override addItem(row: number, column: number, rules: Rule[] | null): this {
    return this.setItem(row, column, rules);
  }
  public override getItem(row: number, column: number): Rule[] | null {
    return super.getItem(row, column)?.map((rule) => this.copyRule(rule)) ?? null;
  }
  public override forEachStored(callback: (rules: Rule[] | null, row: number, column: number) => void): void {
    if (this.numRows && this.numCols) this.forEachStoredInRange(0, 0, this.numRows - 1, this.numCols - 1, callback);
  }
  public override clone(): this {
    const Matrix = this.constructor as new (data: undefined, shape: [number, number]) => this;
    const copy = new Matrix(undefined, [this.numRows, this.numCols]);
    this.forEachStored((rules, row, column) => copy.setItem(row, column, rules));
    return copy;
  }
  /** Returns detached rules in anchor order. */
  public getRules(): PositionedRangeRule<Rule>[] {
    const result: PositionedRangeRule<Rule>[] = [];
    this.forEachStored((rules, row, column) =>
      rules?.forEach((rule) => result.push({ row, column, rule: this.copyRule(rule) })),
    );
    return result;
  }
  /** Finds rules covering the specified logical cell. */
  public findRules(row: number, column: number): PositionedRangeRule<Rule>[] {
    if (!this.data.length) return [];
    if (!trackedIndexes.has(this)) {
      this.addListener(() => {
        rangeIndexes.delete(this);
      });
      trackedIndexes.add(this);
    }
    let index = rangeIndexes.get(this) as PositionedRangeRule<Rule>[] | undefined;
    if (!index) {
      index = this.getRules().sort((a, b) => a.row - b.row);
      rangeIndexes.set(this, index);
    }
    const result: PositionedRangeRule<Rule>[] = [];
    for (const entry of index) {
      if (entry.row > row) break;
      if (entry.column <= column && entry.rule.endRow >= row && entry.rule.endColumn >= column) {
        result.push({ row: entry.row, column: entry.column, rule: this.copyRule(entry.rule) });
      }
    }
    return result;
  }
  /** Replaces the stored anchor groups with a new rule snapshot. */
  public replaceRules(entries: readonly PositionedRangeRule<Rule>[]): void {
    this.assertMutable();
    this.data = [];
    this.indptr = [];
    this.indices = Array(this.numRows + 1).fill(0);
    const groups = new Map<string, { row: number; column: number; rules: Rule[] }>();
    for (const entry of entries) {
      const key = `${entry.row}:${entry.column}`;
      const group = groups.get(key) ?? { row: entry.row, column: entry.column, rules: [] };
      group.rules.push(entry.rule);
      groups.set(key, group);
    }
    for (const group of groups.values()) this.setItem(group.row, group.column, group.rules);
    this.notifyListeners();
  }
}
