import { defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { DimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';
import { cloneCellMatrixElement, type SheetMatrix } from '@searsuite/sear-domain-sheet';
import { type CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import { docSheetTableHeaderOffset } from './DocSheetTableHeaders';
import { mountEmbeddedSheetView, type EmbeddedSheetHost } from './mountEmbeddedSheetView';

/** Creates a Sheet presentation of detached cell values and merges for a document block. */
export function createDocEmbeddedSearCoreEditor({
  sheetMatrix,
  cellMergeMatrix,
}: {
  readonly sheetMatrix: SheetMatrix;
  readonly cellMergeMatrix: CellMergeMatrix;
}) {
  let localSheetMatrix = sheetMatrix.cloneForStaging(cloneCellMatrixElement);
  const [rows, columns] = localSheetMatrix.shape;
  const rowSizes = new DimensionsCSRMatrix(undefined, [1, rows]);
  rowSizes.setDefaultValue(defaultSheetConfig.defaultRowSize);
  const columnSizes = new DimensionsCSRMatrix(undefined, [1, columns]);
  columnSizes.setDefaultValue(defaultSheetConfig.defaultColumnSize);
  const size = Object.freeze({
    width: docSheetTableHeaderOffset.x + (columns ? columnSizes.getDimensionRightBoundaryByIndex(columns - 1) : 0),
    height: docSheetTableHeaderOffset.y + (rows ? rowSizes.getDimensionRightBoundaryByIndex(rows - 1) : 0),
  });

  return {
    getSize: () => size,
    mount: (host: EmbeddedSheetHost) =>
      mountEmbeddedSheetView(
        host,
        size,
        { sheetMatrix: localSheetMatrix.cloneForStaging(cloneCellMatrixElement), cellMergeMatrix, rowSizes, columnSizes },
        docSheetTableHeaderOffset,
        (cells) => { localSheetMatrix = cells; },
      ),
  };
}

export type DocEmbeddedSearCoreEditor = ReturnType<typeof createDocEmbeddedSearCoreEditor>;
