import { defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { DimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';
import { type SheetMatrix } from '@searsuite/sear-domain-sheet';
import { type CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import { mountEmbeddedSheetView, type EmbeddedSheetHost } from './mountEmbeddedSheetView';

/** Creates a Sheet presentation of detached cell values and merges for a document block. */
export function createDocEmbeddedSearCoreEditor({
  sheetMatrix,
  cellMergeMatrix,
}: {
  readonly sheetMatrix: SheetMatrix;
  readonly cellMergeMatrix: CellMergeMatrix;
}) {
  const [rows, columns] = sheetMatrix.shape;
  const rowSizes = new DimensionsCSRMatrix(undefined, [1, rows]);
  rowSizes.setDefaultValue(defaultSheetConfig.defaultRowSize);
  const columnSizes = new DimensionsCSRMatrix(undefined, [1, columns]);
  columnSizes.setDefaultValue(defaultSheetConfig.defaultColumnSize);
  const size = Object.freeze({
    width: defaultSheetConfig.sheetOffsetX + (columns ? columnSizes.getDimensionRightBoundaryByIndex(columns - 1) : 0),
    height: defaultSheetConfig.sheetOffsetY + (rows ? rowSizes.getDimensionRightBoundaryByIndex(rows - 1) : 0),
  });

  return {
    getSize: () => size,
    mount: (host: EmbeddedSheetHost) =>
      mountEmbeddedSheetView(host, size, { sheetMatrix, cellMergeMatrix, rowSizes, columnSizes }),
  };
}

export type DocEmbeddedSearCoreEditor = ReturnType<typeof createDocEmbeddedSearCoreEditor>;
