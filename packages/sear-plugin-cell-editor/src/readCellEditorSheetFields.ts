import { readSheetCellAlignments } from '@searsuite/sear-plugin-alignment';
import { readSheetCellFormats, type CellFormatMatrix } from '@searsuite/sear-plugin-cell-format';
import {
  readSheetDataMatrix,
  readSheetGeometry,
  type SheetGeometryFields,
  type SheetMatrix,
} from '@searsuite/sear-domain-sheet';
import { type DataEngine } from '@searsuite/sear-domain-state';
import { type CSRMatrix } from '@searsuite/sear-domain-matrix';

/** Committed data and dimensions required by the cell editor and its view. */
export interface CellEditorSheetFields extends SheetGeometryFields {
  sheetData: SheetMatrix;
  cellAlignments: CSRMatrix<string> | null;
  cellFormats: CellFormatMatrix | null;
}

/** Reads the shared cell-editor fields from their respective owners. */
export function readCellEditorSheetFields(dataEngine: DataEngine): CellEditorSheetFields | null {
  const geometry = readSheetGeometry(dataEngine);
  const sheetData = readSheetDataMatrix(dataEngine);
  const cellAlignments = readSheetCellAlignments(dataEngine);
  const cellFormats = readSheetCellFormats(dataEngine);
  return sheetData && geometry ? { sheetData, ...geometry, cellAlignments, cellFormats } : null;
}
