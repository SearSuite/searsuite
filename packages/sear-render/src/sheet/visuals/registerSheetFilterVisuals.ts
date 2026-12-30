import { type SheetFilterPlugin } from '@searsuite/sear-plugin-filter';
import { CellVisualIconShape } from '@searsuite/sear-domain-cell-types';
import { type SheetCellVisualReaderRegistry } from '@searsuite/sear-render-registry';

import { readSheetColumnSizes, readSheetRowSizes } from '@searsuite/sear-domain-sheet';
import { readSheetFreeze } from '@searsuite/sear-plugin-freeze';
import { type CursorPlugin, type PointerPlugin, CursorToken, registerPointerTarget } from '@searsuite/sear-render-cursor';
import { type SheetPointerPosition } from '../grid/SheetGridPointerView';

export const SheetFilterHeaderTargetKey = 'sheet.filter.header';
const arrow = { x: 0.8, y: 0, width: 0.2, height: 1 } as const;

/** Both the visual and its interactive region use the same cell-relative placement. */
export function registerSheetFilterTarget(
  source: Pick<SheetFilterPlugin, 'isHeaderCell'>,
  pointer: PointerPlugin<SheetPointerPosition>,
  cursor: CursorPlugin<SheetPointerPosition>,
): () => void {
  return registerPointerTarget(pointer, cursor, {
    key: SheetFilterHeaderTargetKey,
    priority: 25,
    token: CursorToken.Pointer,
    hit: ({ x, y, core, target }) => {
      const row = target?.startRowIndex;
      const column = target?.startColIndex;
      if (row === undefined || column === undefined || !source.isHeaderCell(row, column)) return undefined;
      const data = core.getDataEngine();
      const rows = readSheetRowSizes(data);
      const columns = readSheetColumnSizes(data);
      if (!rows || !columns) return undefined;
      const { sheetOffsetX = 50, sheetOffsetY = 24 } = core.configEngine.getDefaultConfig();
      const freeze = readSheetFreeze(data);
      const scroll = core.renderEngine.scrollManager.getState();
      const start = columns.getDimensionLeftBoundaryByIndex(column);
      const width = columns.getDimensionLeftBoundaryByIndex(column + 1) - start;
      const left = sheetOffsetX + start - (column < freeze.columns ? 0 : scroll.x);
      const top = sheetOffsetY + rows.getDimensionLeftBoundaryByIndex(row) - (row < freeze.rows ? 0 : scroll.y);
      return x >= left + width * arrow.x && x < left + width && y >= top ? { row, column } : undefined;
    },
  });
}

/** Adds header affordances from a semantic filter-header query. */
export function registerSheetFilterVisuals(
  registry: SheetCellVisualReaderRegistry,
  source: Pick<SheetFilterPlugin, 'isHeaderCell'>,
): () => void {
  return registry.registerConditional({
    id: SheetFilterHeaderTargetKey,
    properties: ['contentInsetEnd'],
    read: ({ rowIndex, columnIndex }) =>
      source.isHeaderCell(rowIndex, columnIndex)
        ? [
            {
              id: SheetFilterHeaderTargetKey,
              priority: 0,
              properties: { contentInsetEnd: 22 },
              layers: [
                {
                  slot: 'filter.header.arrow',
                  ...arrow,
                  icon: { shape: CellVisualIconShape.Down, color: '#526477' },
                },
              ],
            },
          ]
        : [],
  });
}
