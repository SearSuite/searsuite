import { Injectable } from '@searsuite/sear-foundation-di';
import { type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { readSheetCellBorders } from '@searsuite/sear-plugin-cell-border';
import { ViewExtensionBase } from '@searsuite/sear-render-event-engine';
import { type CellProperties } from '@searsuite/sear-render-registry';
import { type Node } from '@searsuite/sear-render-node';
import { CellBorderLineNode } from './CellBorderLineNode';
import { renderCellBorders } from './renderCellBorders';

/** Independent scene projection of the border owner's committed field. */
@Injectable()
export class SheetCellBorderView extends ViewExtensionBase<SheetPresentationContext, CellProperties> {
  public static readonly symbol = Symbol.for('SheetCellBorderView');
  /** The cell scene is independent of the selected range. */
  public readonly retainOnInteractionChange = true;

  public constructor() {
    super(new PluginKey('SheetCellBorderView'));
  }

  /** Reuses resolved shared edges that remain visible at the new scroll position. */
  public renderScrolled(context: SheetPresentationContext, previous: readonly Node<CellProperties>[]) {
    const retained = new Map<string, CellBorderLineNode>();
    for (const node of previous) {
      if (node instanceof CellBorderLineNode && node.edgeKey) retained.set(node.edgeKey, node);
    }
    const borders = readSheetCellBorders(context.dataEngine);
    return borders ? renderCellBorders(context, borders, retained) : [];
  }

  public render(context: SheetPresentationContext) {
    const borders = readSheetCellBorders(context.dataEngine);
    return borders ? renderCellBorders(context, borders) : [];
  }
}
