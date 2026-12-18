import type { CSRMatrixData } from '@searsuite/sear-foundation-common';
import { RangeRuleMatrix } from '@searsuite/sear-domain-matrix';
import { assertCellHighlightRule, type CellHighlightRule } from './CellHighlightRule';

/** Sparse range anchors owned by the CellHighlightRule feature. */
export class CellHighlightMatrix extends RangeRuleMatrix<CellHighlightRule> {
  public constructor(
    data: Readonly<CSRMatrixData<CellHighlightRule[] | null>> = { data: [], indices: [0], indptr: [] },
    shape: [number, number] = [0, 0],
  ) {
    super(data, shape);
  }
  protected validateRule(rule: CellHighlightRule, row: number, column: number, shape: number[]): void {
    assertCellHighlightRule(rule, row, column, shape);
  }

  protected copyRule(rule: CellHighlightRule): CellHighlightRule {
    return cloneRule(rule);
  }
}

function cloneRule(rule: CellHighlightRule): CellHighlightRule {
  return {
    ...rule,
    condition: { ...rule.condition },
    ...(rule.appearance ? { appearance: { ...rule.appearance } } : {}),
    ...(rule.predicate
      ? { predicate: { formula: rule.predicate.formula, origin: [...rule.predicate.origin] as [number, number] } }
      : {}),
  };
}
