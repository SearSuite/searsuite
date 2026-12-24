import { SheetCellBorderView } from '@searsuite/sear-render';
import { DefaultEmbeddedSheetPlugins, DefaultEmbeddedSheetViews } from './EmbeddedSheetViewExtensions';
import { createDocEmbeddedSheetFormats, registerDocSheetFormatProjections } from './DocEmbeddedSheetFormats';
import { defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { type TableAttrs, type TableAxisCSR } from '@searsuite/sear-domain-doc';
import { cloneCellMatrixElement, type SheetMatrix } from '@searsuite/sear-domain-sheet';
import { type CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import { createTableAxisDimensions } from '@searsuite/sear-assembly-doc';
import { constrainEmbeddedSheetSize, measureEmbeddedSheet, readEmbeddedSheetGridGeometry } from './measureEmbeddedSheet';
import { mountEmbeddedSheetView, type EmbeddedSheetHost } from './mountEmbeddedSheetView';

/** Creates a Sheet presentation of detached cell values, merges and dimensions for a document block. */
export function createDocEmbeddedSearCoreEditor({
  sheetMatrix,
  cellMergeMatrix,
  rowSizes: rowSizeData,
  columnSizes: columnSizeData,
  tableAttrs,
}: {
  readonly sheetMatrix: SheetMatrix;
  readonly cellMergeMatrix: CellMergeMatrix;
  readonly rowSizes?: TableAxisCSR | undefined;
  readonly columnSizes?: TableAxisCSR | undefined;
  readonly tableAttrs?: TableAttrs | undefined;
}) {
  const [rows, columns] = sheetMatrix.shape;
  const rowSizes = createTableAxisDimensions(rowSizeData, rows, defaultSheetConfig.defaultRowSize);
  const columnSizes = createTableAxisDimensions(columnSizeData, columns, defaultSheetConfig.defaultColumnSize);
  const headerOffset = { x: defaultSheetConfig.sheetOffsetX, y: defaultSheetConfig.sheetOffsetY };
  const size = measureEmbeddedSheet(rowSizes, columnSizes, headerOffset);

  return {
    getSize: (availableWidth = Infinity) => constrainEmbeddedSheetSize(size, availableWidth),
    readGridGeometry: (availableWidth = Infinity, offsetX = 0) => readEmbeddedSheetGridGeometry(rowSizes, columnSizes, headerOffset, availableWidth, offsetX),
    mount: (host: EmbeddedSheetHost, viewportWidth = size.width) => {
      const plugins = host.plugins ?? DefaultEmbeddedSheetPlugins;
      const formats = createDocEmbeddedSheetFormats(tableAttrs, [rows, columns]);
      const views = host.viewExtensions ?? DefaultEmbeddedSheetViews;
      return mountEmbeddedSheetView(
        {
          ...host,
          plugins: [...plugins, ...formats.filter(({ symbol }) => !plugins.some((plugin) => plugin.symbol === symbol))],
          viewExtensions: views.includes(SheetCellBorderView) ? views : [...views, SheetCellBorderView],
          registerCommands: (commands) => {
            host.registerCommands?.(commands);
            registerDocSheetFormatProjections(commands);
          },
        },
        size,
        { sheetMatrix: sheetMatrix.cloneForStaging(cloneCellMatrixElement), cellMergeMatrix, rowSizes, columnSizes },
        headerOffset,
        viewportWidth,
      );
    },
  };
}

export type DocEmbeddedSearCoreEditor = ReturnType<typeof createDocEmbeddedSearCoreEditor>;
