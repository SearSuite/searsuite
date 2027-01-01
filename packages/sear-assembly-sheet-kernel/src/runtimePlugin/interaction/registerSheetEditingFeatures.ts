import { createDocDocumentFormatting, createDocEditStyleRegistry } from '@searsuite/sear-assembly-doc';
import { RichTextInlineStyleRegistry } from '@searsuite/sear-domain-doc';

import { SheetDisplayedValueChanges, CellCommitStrategyRegistry, CellFormatTransferRegistry, ICellFormatLocaleProvider } from '@searsuite/sear-domain-cell-types';

import { IFormulaDateSystemProvider } from '@searsuite/sear-domain-formula-engine';

import { DataEngine } from '@searsuite/sear-domain-state';

import { SheetCellMergePlugin } from '@searsuite/sear-plugin-cell-merge';

import { SheetQueryRegistry } from '@searsuite/sear-assembly-commands';

import { Platform } from '@searsuite/sear-foundation-platform';

import {
  SheetRangeMoveRegistry,
  SheetFormatTransferRegistry,
  SheetClipboardTransferRegistry,
  SheetInteractionReducerRegistry,
} from '@searsuite/sear-assembly-plugin';

import { CellClipboardCodecRegistry, SheetCellInputValidationRegistry } from '@searsuite/sear-domain-cell-types';

import { type PluginManager } from '@searsuite/sear-assembly-plugin';

import { CellTypeCatalog } from '@searsuite/sear-domain-cell';

import { IFormulaParser, IFormulaSourceProvider } from '@searsuite/sear-domain-formula-engine';

import { FormulaParser } from '@searsuite/sear-domain-formula-engine-ts';

import { type Container, Scope } from '@searsuite/sear-foundation-di';

import { SheetCellEditorPlugin } from '@searsuite/sear-plugin-cell-editor';

import { FormulaSourceProviderRegistry, RecalcScheduler } from '@searsuite/sear-plugin-formula';

import { IFormulaResultProvider } from '@searsuite/sear-domain-formula-engine';
import { SheetSelectionPlugin, SheetSelectionProjectionSymbol, type SheetSelectionProjection } from '@searsuite/sear-plugin-selection';

/** Registers selection and document editing without native input or drawing services. */
export function registerSheetEditingFeatures(container: Container, manager: PluginManager): void {
  container.register(IFormulaParser.symbol, FormulaParser, Scope.Singleton);
  container.register(FormulaSourceProviderRegistry.symbol, FormulaSourceProviderRegistry, Scope.Singleton);
  const formulaSources = container.resolve<FormulaSourceProviderRegistry>(FormulaSourceProviderRegistry.symbol);
  container.registerInstance(IFormulaSourceProvider.symbol, formulaSources);

  registerSheetCellEditingFeatures(container, manager);
}

/** Registers the shared cell editor and selection, with formula services supplied by composition. */
export function registerSheetCellEditingFeatures(container: Container, manager: PluginManager): void {
  container.registerFactory(
    SheetSelectionPlugin.symbol,
    () =>
      new SheetSelectionPlugin({
        prepareFilteredNavigation: () => {
          if (container.hasBinding(RecalcScheduler.symbol))
            container.resolve<RecalcScheduler>(RecalcScheduler.symbol).flushPendingResults();
        },
        results: () => container.hasBinding(IFormulaResultProvider.symbol)
          ? container.resolve<IFormulaResultProvider>(IFormulaResultProvider.symbol) : undefined,
        data: container.resolve<DataEngine>(DataEngine.symbol),
        queries: container.resolve<SheetQueryRegistry>(SheetQueryRegistry.symbol),
        merges: container.resolve<SheetCellMergePlugin>(SheetCellMergePlugin.symbol),
        rangeMoves: container.resolve<SheetRangeMoveRegistry>(SheetRangeMoveRegistry.symbol),
        validation: container.resolve<SheetCellInputValidationRegistry>(SheetCellInputValidationRegistry.symbol),
        codecs: container.resolve<CellClipboardCodecRegistry>(CellClipboardCodecRegistry.symbol),
        formats: container.resolve<SheetFormatTransferRegistry>(SheetFormatTransferRegistry.symbol),
        ownerData: container.resolve<SheetClipboardTransferRegistry>(SheetClipboardTransferRegistry.symbol),
        interactionReducers: container.resolve<SheetInteractionReducerRegistry>(SheetInteractionReducerRegistry.symbol),
        platform: container.resolve<Platform>(Platform.symbol),
        ...(container.hasBinding(SheetSelectionProjectionSymbol) ? { projection: container.resolve<SheetSelectionProjection>(SheetSelectionProjectionSymbol) } : {}),
      }),
    Scope.Singleton,
  );

  CellTypeCatalog.install(container);
  if (!container.hasBinding(RichTextInlineStyleRegistry.symbol))
    container.registerFactory(RichTextInlineStyleRegistry.symbol, () => createDocEditStyleRegistry(), Scope.Singleton);
  container.registerFactory(
    SheetCellEditorPlugin.symbol,
    () =>
      new SheetCellEditorPlugin({
        displayedValueChanges: container.resolve<SheetDisplayedValueChanges>(SheetDisplayedValueChanges.symbol),
        data: container.resolve<DataEngine>(DataEngine.symbol),
        merges: container.resolve<SheetCellMergePlugin>(SheetCellMergePlugin.symbol),
        selection: container.resolve<SheetSelectionPlugin>(SheetSelectionPlugin.symbol),
        platform: container.resolve<Platform>(Platform.symbol),
        commitStrategies: container.resolve<CellCommitStrategyRegistry>(CellCommitStrategyRegistry.symbol),
        interactionReducers: container.resolve<SheetInteractionReducerRegistry>(SheetInteractionReducerRegistry.symbol),
        queries: container.resolve<SheetQueryRegistry>(SheetQueryRegistry.symbol),
        ...(container.hasBinding(IFormulaSourceProvider.symbol)
          ? { formulaSourceProvider: container.resolve<IFormulaSourceProvider>(IFormulaSourceProvider.symbol) }
          : {}),
        ...(container.hasBinding(IFormulaParser.symbol)
          ? { formulaParser: container.resolve<IFormulaParser>(IFormulaParser.symbol) }
          : {}),
        cellFormatLocaleProvider: container.resolve<ICellFormatLocaleProvider>(ICellFormatLocaleProvider.symbol),
        inputValidation: container.resolve<SheetCellInputValidationRegistry>(SheetCellInputValidationRegistry.symbol),
        ...(container.hasBinding(IFormulaDateSystemProvider.symbol)
          ? { dateSystemProvider: container.resolve<IFormulaDateSystemProvider>(IFormulaDateSystemProvider.symbol) }
          : {}),
        cellCodecs: container.resolve<CellClipboardCodecRegistry>(CellClipboardCodecRegistry.symbol),
        formatCodecs: container.resolve<CellFormatTransferRegistry>(CellFormatTransferRegistry.symbol),
        formatting: createDocDocumentFormatting(container.resolve(RichTextInlineStyleRegistry.symbol)),
        inlineStyles: container.resolve(RichTextInlineStyleRegistry.symbol),
      }),
    Scope.Singleton,
  );
  const cellEditor = container.resolve<SheetCellEditorPlugin>(SheetCellEditorPlugin.symbol);
  manager.registerPlugin(cellEditor);
}
