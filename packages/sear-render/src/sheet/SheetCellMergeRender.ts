import { PositionRect } from '@searsuite/sear-foundation-rect';
import { ViewExtensionBase } from '@searsuite/sear-render-event-engine';
import { type SheetGridRenderContext } from './SheetGridRenderContext';
import { SearError } from '@searsuite/sear-foundation-error';
import { type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { ConfigUnit, defaultSheetConfig } from '@searsuite/sear-assembly-config';

import { readSheetCellMerges } from '@searsuite/sear-plugin-cell-merge';
import { readSheetFixedRows } from '@searsuite/sear-plugin-fixed-row';
import { readSheetFreeze } from '@searsuite/sear-plugin-freeze';
import { readSheetDataMatrix, readSheetColumnSizes, readSheetRowSizes } from '@searsuite/sear-domain-sheet';
import { CellProperties, CellRegion, EmptyCell, SheetCellVisualReaderRegistry } from '@searsuite/sear-render-registry';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { CellVisualLayerNode, Node } from '@searsuite/sear-render-node';
import { EventWithOffsetAndTarget } from '@searsuite/sear-render-event-engine';
import { getSheetRangePositionRect } from './getSheetRangePositionRect';
import { activeFixedRowOffsets } from './SheetFreezeLayout';

const key = new PluginKey('SheetCellMergeRender');
const renderConfig = { defaultBorderColor: 'rgba(220, 221, 229, 1)' };

/** Renders merged ranges owned by SheetCellMergePlugin. */
@Injectable()
export class SheetCellMergeRender extends ViewExtensionBase<SheetPresentationContext, CellProperties> {
  readonly #cellVisualReaders: SheetCellVisualReaderRegistry;

  public static readonly symbol = Symbol.for('SheetCellMergeRender');
  public static readonly pluginKey = key;
  public readonly depth = 1;

  public constructor(
    @Inject(SheetCellVisualReaderRegistry.symbol)
    cellVisualReaders: SheetCellVisualReaderRegistry,
  ) {
    super(key);
    this.#cellVisualReaders = cellVisualReaders;
  }

  public getConfig(searCore: SheetGridRenderContext): typeof renderConfig {
    return searCore.configEngine.getConfig(this.key) as typeof renderConfig;
  }

  public override registerConfig() {
    return [{ key: this.key, config: new ConfigUnit(renderConfig) }];
  }

  public onMouseDown(_searCore: SheetPresentationContext, _event: EventWithOffsetAndTarget<CellProperties>): void {}
  public onMouseMove(_searCore: SheetPresentationContext, _event: EventWithOffsetAndTarget<CellProperties>): void {}
  public onMouseUp(_searCore: SheetPresentationContext, _event: EventWithOffsetAndTarget<CellProperties>): void {}

  public render(
    searCore: SheetGridRenderContext,
    offset: { x: number; y: number } = { x: defaultSheetConfig.sheetOffsetX, y: defaultSheetConfig.sheetOffsetY },
  ) {
    const dataEngine = searCore.getDataEngine();
    const sheetData = readSheetDataMatrix(dataEngine);
    const rowSizes = readSheetRowSizes(dataEngine);
    const columnSizes = readSheetColumnSizes(dataEngine);
    const merges = readSheetCellMerges(dataEngine);
    const freeze = readSheetFreeze(dataEngine);
    const fixedRows = readSheetFixedRows(dataEngine);
    if (!sheetData || !rowSizes || !columnSizes || !merges) {
      throw new SearError('Sheet data fields are not found in SheetCellMergeRender render.');
    }
    const { renderCoordinatorManager } = searCore.renderEngine;
    const config = this.getConfig(searCore);
    const nodes: Node<CellProperties>[] = [];
    const scroll = freeze.rows || freeze.columns || fixedRows
      ? searCore.renderEngine.scrollManager.getState() : { x: 0, y: 0 };
    const fixedOffsets = fixedRows
      ? activeFixedRowOffsets(
          fixedRows,
          rowSizes,
          scroll.y,
          freeze.rows,
          offset.y,
        )
      : new Map<number, number>();
    merges.forEachStored((value, row, column) => {
      if (value === null) return;
      const bounds = getSheetRangePositionRect([row, column], [value.endRow, value.endColumn], {
        rowSizes,
        columnSizes,
        offsetX: offset.x,
        offsetY: offset.y,
      });
      if (!bounds) return;
      let { width, height } = bounds;
      // A frozen anchor should only cover the visible part of its scrolling tail.
      if (row < freeze.rows && value.endRow >= freeze.rows)
        height = Math.max(rowSizes.getDimensionLeftBoundaryByIndex(freeze.rows) + offset.y - bounds.y,
          bounds.height - scroll.y);
      if (column < freeze.columns && value.endColumn >= freeze.columns)
        width = Math.max(columnSizes.getDimensionLeftBoundaryByIndex(freeze.columns) + offset.x - bounds.x,
          bounds.width - scroll.x);
      const positionRect = new PositionRect<undefined>(bounds.x, bounds.y, width, height);
      const fixedY = fixedOffsets.get(row);
      if (fixedY !== void 0) positionRect.y = fixedY;
      const stickyTop = row < freeze.rows || fixedY !== void 0;
      const stickyLeft = column < freeze.columns;
      const affix = { ...(stickyTop ? { top: positionRect.y } : {}), ...(stickyLeft ? { left: positionRect.x } : {}) };
      const visual = this.#cellVisualReaders.readVisual({ rowIndex: row, columnIndex: column });
      const visualProperties = visual.properties;
      const property: CellProperties = {
        ...visualProperties,
        type: EmptyCell.symbol,
        region: CellRegion.Grid,
        stroke: visualProperties.stroke ?? config.defaultBorderColor,
        startColIndex: column,
        endColIndex: value.endColumn,
        startRowIndex: row,
        endRowIndex: value.endRow,
        depth: this.depth,
      };
      const cell = renderCoordinatorManager.create(
        sheetData.getItem(row, column) || { type: EmptyCell.symbol },
        positionRect,
        property,
        renderCoordinatorManager.createCellContext(row, column),
      );
      const rendered = cell?.render();
      if (rendered) {
        const renderedNodes = Array.isArray(rendered) ? rendered : [rendered];
        const visualNodes = visual.layers.map(
          (layer) =>
            new CellVisualLayerNode<CellProperties>(
              positionRect,
              {
                depth: this.depth + 0.5 + (layer.zIndex ?? 0) * 0.125,
                semanticOwner: layer.slot,
                semanticRole: 'cell-visual-layer',
              },
              layer,
            ),
        );
        if (stickyTop || stickyLeft) {
          renderedNodes.forEach((node) => node.setStickyTree(true, affix));
          visualNodes.forEach((node) => node.setStickyTree(true, affix));
        }
        nodes.push(...renderedNodes, ...visualNodes);
      }
    });
    return nodes;
  }
}
