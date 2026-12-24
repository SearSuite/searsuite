import { DocTableCellFormatAttribute, type TableAttrs } from '@searsuite/sear-domain-doc';
import { type CSRMatrixData } from '@searsuite/sear-foundation-common';
import { SheetVerticalAlignmentPlugin, VerticalAlignmentMatrix } from '@searsuite/sear-plugin-alignment';
import { CellBorderMatrix, SheetCellBorderPlugin, type SheetCellBorder } from '@searsuite/sear-plugin-cell-border';
import { CellFillMatrix, SheetCellFillPlugin, type SheetCellFill } from '@searsuite/sear-plugin-cell-fill';

/** Sheet owners for the persisted Doc table attributes. */
export const docTableFormatOwners = {
  [DocTableCellFormatAttribute.Fill]: SheetCellFillPlugin,
  [DocTableCellFormatAttribute.Border]: SheetCellBorderPlugin,
  [DocTableCellFormatAttribute.VerticalAlignment]: SheetVerticalAlignmentPlugin,
};

/** Maps persisted owner publications back to the same attributes used for Doc projections. */
export function resolveDocSheetFormatAttribute(modules: readonly string[]) {
  return Object.values(DocTableCellFormatAttribute).find((attribute) =>
    modules.includes(docTableFormatOwners[attribute].documentState.key));
}

/** Creates the same detached sparse owners for native transfers and embedded Sheet sessions. */
export function createDocTableFormatOwners(attrs: TableAttrs | undefined, shape: [number, number]) {
  return [
    {
      symbol: SheetCellFillPlugin.symbol,
      create: () => new SheetCellFillPlugin({
        cellFills: new CellFillMatrix(attrs?.[DocTableCellFormatAttribute.Fill] as CSRMatrixData<SheetCellFill> | undefined, shape),
      }),
    },
    {
      symbol: SheetCellBorderPlugin.symbol,
      create: () => new SheetCellBorderPlugin({
        cellBorders: new CellBorderMatrix(attrs?.[DocTableCellFormatAttribute.Border] as CSRMatrixData<SheetCellBorder> | undefined, shape),
      }),
    },
    {
      symbol: SheetVerticalAlignmentPlugin.symbol,
      create: () => new SheetVerticalAlignmentPlugin({
        cellVerticalAlignments: new VerticalAlignmentMatrix(
          attrs?.[DocTableCellFormatAttribute.VerticalAlignment] as CSRMatrixData<string> | undefined, shape),
      }),
    },
  ] as const;
}

