import { CellType, type CellMatrixElement } from '@searsuite/sear-domain-cell-types';
import type { IFormulaSourceProvider } from './IFormulaSourceProvider';

/** Capture the live workbook reference text for a copied, exported or undoable cell. */
export function withCurrentFormulaSource(
  cell: CellMatrixElement, row: number, column: number, sources: IFormulaSourceProvider | undefined,
): CellMatrixElement {
  if (!sources || cell.type !== CellType.Formula) return cell;
  const formula = sources.getFormulaSource(row, column);
  return formula === undefined || formula === cell.formula ? cell : { ...cell, formula };
}
