import { createSheetTransaction, defineSheetCommand, type SheetCommandBus } from '@searsuite/sear-assembly-commands';
import { Pipeline, type PluginKey } from '@searsuite/sear-assembly-plugin';
import { type EmbeddedSheetPluginContribution } from '@searsuite/sear-assembly-sheet-kernel';
import { DocTableCellFormatAttribute, type TableAttrs } from '@searsuite/sear-domain-doc';
import { type UpdateCellOTOperation } from '@searsuite/sear-domain-ot';
import { type CSRMatrixData } from '@searsuite/sear-foundation-common';
import { SheetVerticalAlignmentPlugin, VerticalAlignmentMatrix } from '@searsuite/sear-plugin-alignment';
import { CellBorderMatrix, SheetCellBorderPlugin, type SheetCellBorder } from '@searsuite/sear-plugin-cell-border';
import { CellFillMatrix, SheetCellFillPlugin, type SheetCellFill } from '@searsuite/sear-plugin-cell-fill';

export function createDocEmbeddedSheetFormats(attrs: TableAttrs | undefined, shape: [number, number]): EmbeddedSheetPluginContribution[] {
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
  ];
}

const formatOwners: Record<DocTableCellFormatAttribute, PluginKey> = {
  [DocTableCellFormatAttribute.Fill]: SheetCellFillPlugin.pluginKey,
  [DocTableCellFormatAttribute.Border]: SheetCellBorderPlugin.pluginKey,
  [DocTableCellFormatAttribute.VerticalAlignment]: SheetVerticalAlignmentPlugin.pluginKey,
};

type FormatProjection = {
  readonly attribute: DocTableCellFormatAttribute;
  readonly operations: readonly UpdateCellOTOperation<unknown>[];
};

/** Applies committed Doc deltas to the owners already mounted in the Sheet kernel. */
export const applyDocSheetFormatProjections = defineSheetCommand<readonly FormatProjection[]>('doc.sheetTable.projectFormats');

export function registerDocSheetFormatProjections(commands: SheetCommandBus): void {
  commands.register(applyDocSheetFormatProjections, (updates) => ({
    id: applyDocSheetFormatProjections.id,
    execute: () => {
      const pipeline = new Pipeline(applyDocSheetFormatProjections.id);
      for (const { attribute, operations } of updates) {
        if (operations.length) pipeline.addTransaction(applyDocSheetFormatProjections.id,
          createSheetTransaction(formatOwners[attribute], operations));
      }
      return { pipeline };
    },
  }));
}
