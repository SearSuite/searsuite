import { defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { type TableAxisCSR } from '@searsuite/sear-domain-doc';
import { cloneCellMatrixElement, type SheetMatrix } from '@searsuite/sear-domain-sheet';
import { type CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import { createTableAxisDimensions } from '../../createTableAxisDimensions';
import { constrainEmbeddedSheetSize, measureEmbeddedSheet, readEmbeddedSheetGridGeometry } from './measureEmbeddedSheet';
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
  const headerOffset = { x: defaultSheetConfig.sheetOffsetX, y: defaultSheetConfig.sheetOffsetY };
  const size = measureEmbeddedSheet(rowSizes, columnSizes, headerOffset);

  return {
    getSize: (availableWidth = Infinity) => constrainEmbeddedSheetSize(size, availableWidth),
    readGridGeometry: (availableWidth = Infinity, offsetX = 0) => readEmbeddedSheetGridGeometry(rowSizes, columnSizes, headerOffset, availableWidth, offsetX),
    mount: (host: EmbeddedSheetHost, viewportWidth = size.width) =>
      mountEmbeddedSheetView(
        host,
        size,
        { sheetMatrix: sheetMatrix.cloneForStaging(cloneCellMatrixElement), cellMergeMatrix, rowSizes, columnSizes },
        headerOffset,
        viewportWidth,
      ),
  };
}

export type DocEmbeddedSearCoreEditor = ReturnType<typeof createDocEmbeddedSearCoreEditor>;
