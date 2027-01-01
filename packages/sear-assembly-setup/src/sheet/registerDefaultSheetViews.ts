import { SheetGridPointerView, SheetDataValidationView } from '@searsuite/sear-render';
import { CursorPlugin, PointerPlugin } from '@searsuite/sear-render-cursor';
import { registerSheetFilterVisuals, registerSheetFilterTarget } from '@searsuite/sear-render';

import { createBuiltinSheetCellView, SheetCellBorderView } from '@searsuite/sear-render';
import { SheetRenderCoordinatorManager } from '@searsuite/sear-render-registry';
import { ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';
import { registerSheetDropdownView } from './runtimePlugin/dropdown/registerSheetDropdownView';
import { registerSheetCheckboxView } from './runtimePlugin/checkbox/registerSheetCheckboxView';

import { SheetCommandBus, SheetQueryRegistry } from '@searsuite/sear-assembly-commands';

import { CellTypeCatalog } from '@searsuite/sear-domain-cell';

import { ReadFormatPainterState } from '@searsuite/sear-plugin-format-painter';
import { CommitCellEditCommand, IsCellEditingQuery, ReadFormulaEditDraftQuery } from '@searsuite/sear-plugin-cell-editor';
import { type SearCoreSheet } from '@searsuite/sear-assembly-core';

import { type Container, Scope } from '@searsuite/sear-foundation-di';
import { CoordinateEngine } from '@searsuite/sear-render-coord';

import { SheetDataValidationPlugin } from '@searsuite/sear-plugin-data-validation';

import { SheetDropdownPlugin } from '@searsuite/sear-plugin-dropdown';
import { SheetFilterPlugin } from '@searsuite/sear-plugin-filter';

import { type CellProperties } from '@searsuite/sear-render-registry';


import { registerSheetInteractionViews } from './runtimePlugin/interaction/registerSheetInteractionViews';
import { registerSheetInteractionDecorationViews } from './runtimePlugin/postFormulaInteraction/registerSheetInteractionDecorationViews';
import { registerSheetViews } from './runtimePlugin/render/registerSheetViews';

import { SheetCellVisualReaderRegistry } from '@searsuite/sear-render-registry';
import { registerSheetClipboardViewBindings } from './runtimePlugin/clipboard/registerSheetClipboardViewBindings';
/** Attaches the selected built-in presentations to existing business state owners. */
export function registerDefaultSheetViews(
  container: Container,
  renderOnly = false,
): void {
  const views = container.resolve<ViewExtensionRegistry<SearCoreSheet, CellProperties>>(ViewExtensionRegistry.symbol);
  if (!renderOnly) {
    container.register(SheetGridPointerView.symbol, SheetGridPointerView, Scope.Singleton);
    views.register(container.resolve<SheetGridPointerView>(SheetGridPointerView.symbol));
  }
  const validationPlugin = container.resolve<SheetDataValidationPlugin>(SheetDataValidationPlugin.symbol);
  const dropdown = container.resolve<SheetDropdownPlugin>(SheetDropdownPlugin.symbol);
  const filterPlugin = container.resolve<SheetFilterPlugin>(SheetFilterPlugin.symbol);
  views.register(
    new SheetDataValidationView({
      source: validationPlugin,
      hasDropdownArrow: (row, column) => !!dropdown.readIndicator(row, column)?.showArrow,
      registry: container.resolve<SheetCellVisualReaderRegistry>(SheetCellVisualReaderRegistry.symbol),
      commands: container.resolve<SheetCommandBus>(SheetCommandBus.symbol),
      coordinates: container.resolve<CoordinateEngine>(CoordinateEngine.symbol),
      deferToSelection: () => {
        const queries = container.resolve<SheetQueryRegistry>(SheetQueryRegistry.symbol);
        return (queries.has(ReadFormatPainterState) && !!queries.run(ReadFormatPainterState, undefined).mode) ||
          (queries.has(ReadFormulaEditDraftQuery) && !!queries.run(ReadFormulaEditDraftQuery, undefined)?.text.startsWith('='));
      },
      beforeChange: () => {
        const queries = container.resolve<SheetQueryRegistry>(SheetQueryRegistry.symbol);
        if (!queries.has(IsCellEditingQuery) || !queries.run(IsCellEditingQuery, undefined)) return true;
        container.resolve<SheetCommandBus>(SheetCommandBus.symbol).run(CommitCellEditCommand, undefined);
        return !queries.run(IsCellEditingQuery, undefined);
      },
    }),
  );
  views.register(new SheetCellBorderView());
  views.register(container.resolve<CoordinateEngine>(CoordinateEngine.symbol));
  registerSheetViews(container);
  registerSheetInteractionViews(container, renderOnly);
  if (!renderOnly) registerSheetClipboardViewBindings(container);
  views.register(
    createBuiltinSheetCellView(
      container.resolve<SheetRenderCoordinatorManager>(SheetRenderCoordinatorManager.symbol),
      container.resolve<CellTypeCatalog>(CellTypeCatalog.symbol),
    ),
  );
  registerSheetFilterVisuals(
    container.resolve<SheetCellVisualReaderRegistry>(SheetCellVisualReaderRegistry.symbol),
    filterPlugin,
  );
  if (!renderOnly) {
    registerSheetFilterTarget(filterPlugin, container.resolve(PointerPlugin.symbol), container.resolve(CursorPlugin.symbol));
    registerSheetInteractionDecorationViews(container);
  }
  registerSheetCheckboxView(container);
  registerSheetDropdownView(container);
}
