import { type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { type SheetConfig } from '@searsuite/sear-assembly-config';
import { computeViewportRange } from '../../ViewportRange';
import { getSheetRangePositionRect } from '../getSheetRangePositionRect';
import { readSheetRowSizes, readSheetColumnSizes } from '@searsuite/sear-domain-sheet';
import { readSheetCellMerges } from '@searsuite/sear-plugin-cell-merge';
import { type CellBorderMatrix } from '@searsuite/sear-plugin-cell-border';
import { CellBorderLineNode } from './CellBorderLineNode';
import { projectGridBorderLines } from './projectGridBorderLines';

/** Builds only visible edge nodes; merged interiors never receive custom strokes. */
export function renderCellBorders(
  core: SheetPresentationContext, matrix: CellBorderMatrix, retained?: ReadonlyMap<string, CellBorderLineNode>,
): CellBorderLineNode[] {
  const engine = core.getDataEngine();
  const rowSizes = readSheetRowSizes(engine);
  const columnSizes = readSheetColumnSizes(engine);
  if (!rowSizes || !columnSizes) return [];
  const config = core.configEngine.getDefaultConfig() as Partial<SheetConfig>;
  const context = { rowSizes, columnSizes, offsetX: config.sheetOffsetX ?? 50, offsetY: config.sheetOffsetY ?? 24 };
  const range = computeViewportRange(core.renderEngine.scrollManager, rowSizes, columnSizes, {
    x: context.offsetX, y: context.offsetY,
  });
  const merges = readSheetCellMerges(engine);
  const lines = projectGridBorderLines(matrix, range,
    (row, column) => getSheetRangePositionRect([row, column], [row, column], context),
    (row, column) => {
      const merge = merges?.findRange(row, column);
      return merge ? [merge.getPoint(0), merge.getPoint(1)] : undefined;
    });
  return lines.map(({ key, line, stroke }) => {
    const existing = retained?.get(key);
    return existing?.matches(line, stroke) ? existing : new CellBorderLineNode(line, stroke, key);
  });
}
