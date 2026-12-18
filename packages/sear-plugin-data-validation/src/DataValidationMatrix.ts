import type { CSRMatrixData } from '@searsuite/sear-foundation-common';
import { RangeRuleMatrix } from '@searsuite/sear-domain-matrix';
import { assertDataValidationRule, type DataValidationRule } from './DataValidationRule';

/** Sparse range anchors owned by the DataValidationRule feature. */
export class DataValidationMatrix extends RangeRuleMatrix<DataValidationRule> {
  public constructor(
    data: Readonly<CSRMatrixData<DataValidationRule[] | null>> = { data: [], indices: [0], indptr: [] },
    shape: [number, number] = [0, 0],
  ) {
    super(data, shape);
  }
  protected validateRule(rule: DataValidationRule, row: number, column: number, shape: number[]): void {
    assertDataValidationRule(rule, row, column, shape);
  }

  protected copyRule(rule: DataValidationRule): DataValidationRule {
    return cloneRule(rule);
  }
}

function cloneRule(rule: DataValidationRule): DataValidationRule {
  return {
    ...rule,
    condition: {
      ...rule.condition,
      ...(rule.condition.options ? { options: rule.condition.options.map((option) => ({ ...option })) } : {}),
      ...(rule.condition.sourceRange
        ? {
            sourceRange: {
              start: [...rule.condition.sourceRange.start] as [number, number],
              end: [...rule.condition.sourceRange.end] as [number, number],
            },
          }
        : {}),
    },
  };
}
