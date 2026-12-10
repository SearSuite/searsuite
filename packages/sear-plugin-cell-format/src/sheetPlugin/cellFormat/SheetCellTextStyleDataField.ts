import { type SheetCellTextStyle } from '@searsuite/sear-domain-cell-types';
import { type CSRMatrix } from '@searsuite/sear-domain-matrix';
import { SheetDataFieldNamespace } from '@searsuite/sear-domain-sheet';
import { type DataEngine } from '@searsuite/sear-domain-state';

/** Field published by the cell typography owner. */
export const SheetCellTextStyleFieldKey = 'sheet.cellTextStyle';

/** Reads the committed matrix of cell typography and wrapping settings. */
export function readSheetCellTextStyles(dataEngine: DataEngine): CSRMatrix<SheetCellTextStyle | null> | null {
  return dataEngine.readDataViewField<CSRMatrix<SheetCellTextStyle | null>>(SheetDataFieldNamespace, SheetCellTextStyleFieldKey) ?? null;
}
