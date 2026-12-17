import { createFormulaError, FormulaErrorCode } from '@searsuite/sear-domain-formula-engine';
import { type CellFormulaValueConverter } from '@searsuite/sear-plugin-formula';
import { CheckboxCellType, isCheckboxCell } from './CheckboxCellValue';

/** Formula semantics of persisted checkbox cells. */
export function createCheckboxFormulaValueConverter(): CellFormulaValueConverter {
  return {
    cellType: CheckboxCellType,
    toFormulaValue: (cell) => isCheckboxCell(cell) ? cell.value : createFormulaError(FormulaErrorCode.Value),
  };
}
