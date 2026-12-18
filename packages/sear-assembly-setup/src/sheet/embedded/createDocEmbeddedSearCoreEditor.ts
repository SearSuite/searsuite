import { defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { type TableAxisCSR } from '@searsuite/sear-domain-doc';
import { cloneCellMatrixElement, type SheetMatrix } from '@searsuite/sear-domain-sheet';
import { type CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import { createTableAxisDimensions } from '../../createTableAxisDimensions';
import { docSheetTableHeaderOffset } from './DocSheetTableHeaders';
import { mountEmbeddedSheetView, type EmbeddedSheetHost } from './mountEmbeddedSheetView';

/** Creates a Sheet presentation of detached cell values, merges and dimensions for a document block. */
export function createDocEmbeddedSearCoreEditor({
  sheetMatrix,
  cellMergeMatrix,
  rowSizes: rowSizeData,
  columnSizes: columnSizeData,
}: {
  readonly sheetMatrix: SheetMatrix;
  readonly cellMergeMatrix: CellMergeMatrix;
  readonly rowSizes?: TableAxisCSR | undefined;
  readonly columnSizes?: TableAxisCSR | undefined;
}) {
  const [rows, columns] = sheetMatrix.shape;
  const rowSizes = createTableAxisDimensions(rowSizeData, rows, defaultSheetConfig.defaultRowSize);
  const columnSizes = createTableAxisDimensions(columnSizeData, columns, defaultSheetConfig.defaultColumnSize);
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
        { sheetMatrix: sheetMatrix.cloneForStaging(cloneCellMatrixElement), cellMergeMatrix, rowSizes, columnSizes },
        docSheetTableHeaderOffset,
      ),
  };
}

export type DocEmbeddedSearCoreEditor = ReturnType<typeof createDocEmbeddedSearCoreEditor>;
