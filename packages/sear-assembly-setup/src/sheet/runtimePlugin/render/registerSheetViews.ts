import { ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';
import { type SearCoreSheet } from '@searsuite/sear-assembly-core';

import { type Container, Scope } from '@searsuite/sear-foundation-di';
import { SheetColumnLabelView, SheetCornerView, SheetGridView, SheetGridRender, SheetRowNumberView } from '@searsuite/sear-render';
import { SheetCellMergeRender } from '@searsuite/sear-render';
import { type CellProperties } from '@searsuite/sear-render-registry';

/** Registers render-owned plugins in the order expected by the sheet scene. */
export function registerSheetViews(container: Container): void {
  const views = container.resolve<ViewExtensionRegistry<SearCoreSheet, CellProperties>>(ViewExtensionRegistry.symbol);
  registerSheetGridViews(container);
  views.register(container.resolve<SheetCellMergeRender>(SheetCellMergeRender.symbol));
  views.register(container.resolve<SheetGridView>(SheetGridView.symbol));
}

/** Registers the grid, header and merge renderers shared by Sheet presentations. */
export function registerSheetGridViews(container: Container): void {
  container.register(SheetCellMergeRender.symbol, SheetCellMergeRender, Scope.Singleton);
  container.register(SheetCornerView.symbol, SheetCornerView, Scope.Singleton);
  container.register(SheetColumnLabelView.symbol, SheetColumnLabelView, Scope.Singleton);
  container.register(SheetRowNumberView.symbol, SheetRowNumberView, Scope.Singleton);
  container.register(SheetGridRender.symbol, SheetGridRender, Scope.Singleton);
  container.register(SheetGridView.symbol, SheetGridView, Scope.Singleton);
}
