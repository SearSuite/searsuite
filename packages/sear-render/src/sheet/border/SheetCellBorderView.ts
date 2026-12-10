import { SheetSelectionPlugin } from '@searsuite/sear-plugin-selection';
import { type SearCoreSheet } from '@searsuite/sear-assembly-core';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { readSheetCellBorders } from '@searsuite/sear-plugin-cell-border';
import { ViewExtensionBase } from '@searsuite/sear-render-event-engine';
import { type CellProperties } from '@searsuite/sear-render-registry';
import { type Node } from '@searsuite/sear-render-node';
import { CellBorderLineNode } from './CellBorderLineNode';
import { renderCellBorders } from './renderCellBorders';

/** Independent scene projection of the border owner's committed field. */
export class SheetCellBorderView extends ViewExtensionBase<SearCoreSheet, CellProperties> {
  /** The cell scene is independent of the selected range. */
  public readonly retainOnOwnerChange = [SheetSelectionPlugin.pluginKey];

  public constructor() {
    super(new PluginKey('SheetCellBorderView'));
  }

  /** Reuses resolved shared edges that remain visible at the new scroll position. */
  public renderScrolled(context: SearCoreSheet, previous: readonly Node<CellProperties>[]) {
    const retained = new Map<string, CellBorderLineNode>();
    for (const node of previous) {
      if (node instanceof CellBorderLineNode && node.edgeKey) retained.set(node.edgeKey, node);
    }
    const borders = readSheetCellBorders(context.dataEngine);
    return borders ? renderCellBorders(context, borders, retained) : [];
  }

  public render(context: SearCoreSheet) {
    const borders = readSheetCellBorders(context.dataEngine);
    return borders ? renderCellBorders(context, borders) : [];
  }
}
