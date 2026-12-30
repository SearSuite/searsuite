import { SheetCellEditorView, SheetSelectionView } from '@searsuite/sear-render';

import { TextShaper } from '@searsuite/sear-render-metrics';

import { CoordinateTransformer } from '@searsuite/sear-render-context';

import { SheetEmbeddedEditor } from '@searsuite/sear-sheet-editor-contract';

import { SheetCommandBus } from '@searsuite/sear-assembly-commands';

import { SheetCellMergePlugin } from '@searsuite/sear-plugin-cell-merge';

import { Platform } from '@searsuite/sear-foundation-platform';

import { ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';

import { SheetRangeDrag } from '@searsuite/sear-render';

import { UserInteractionService } from '@searsuite/sear-foundation-user-interaction';

import { type SearCoreSheet } from '@searsuite/sear-assembly-core';

import { type Container, Scope } from '@searsuite/sear-foundation-di';

import { FormulaReferencePickService, SheetCellEditorPlugin } from '@searsuite/sear-plugin-cell-editor';

import { FormulaReferenceHighlighter, Highlighter } from '@searsuite/sear-render';

import { SheetSelectionPlugin } from '@searsuite/sear-plugin-selection';

import { SheetHighlightRegistry } from '@searsuite/sear-render';

import { type SheetPointerPosition } from '@searsuite/sear-render';
import { CursorPlugin, PointerPlugin, DragPlugin } from '@searsuite/sear-render-cursor';
import { FocusPlugin, ShortcutPlugin, TextInput } from '@searsuite/sear-render-input';
import { type CellProperties } from '@searsuite/sear-render-registry';

/** Registers native input adapters and the editing view for an assembled business kernel. */
export function registerSheetInteractionViews(
  container: Container,
  renderOnly = false,
): void {
  container.register(SheetRangeDrag.symbol, SheetRangeDrag, Scope.Singleton);
  container.register(SheetHighlightRegistry.symbol, SheetHighlightRegistry, Scope.Singleton);
  if (renderOnly) return;
  container
    .resolve<SheetRangeDrag>(SheetRangeDrag.symbol)
    .setUserInteraction(
      container.hasBinding(UserInteractionService.symbol)
        ? container.resolve<UserInteractionService>(UserInteractionService.symbol)
        : undefined,
    );
  container.register(Highlighter.symbol, FormulaReferenceHighlighter, Scope.Singleton);
  const cellEditor = container.resolve<SheetCellEditorPlugin>(SheetCellEditorPlugin.symbol);
  const view = new SheetCellEditorView(cellEditor, {
    merges: container.resolve<SheetCellMergePlugin>(SheetCellMergePlugin.symbol),
    selection: container.resolve<SheetSelectionPlugin>(SheetSelectionPlugin.symbol),
    onFillHandleDoubleClick: (event) =>
      container.resolve<SheetSelectionView>(SheetSelectionView.symbol).onFillHandleDoubleClick(event),
    textInput: container.resolve<TextInput>(TextInput.symbol),
    shortcuts: container.resolve<ShortcutPlugin>(ShortcutPlugin.symbol),
    focus: container.resolve<FocusPlugin>(FocusPlugin.symbol),
    pointer: container.resolve<PointerPlugin<SheetPointerPosition>>(PointerPlugin.symbol),
    drag: container.resolve<DragPlugin>(DragPlugin.symbol),
    cursor: container.resolve<CursorPlugin<SheetPointerPosition>>(CursorPlugin.symbol),
    platform: container.resolve<Platform>(Platform.symbol),
    highlighter: container.resolve<Highlighter>(Highlighter.symbol),
    coordinates: container.resolve<CoordinateTransformer>(CoordinateTransformer.symbol),
    embeddedEditor: container.resolve<SheetEmbeddedEditor>(SheetEmbeddedEditor.symbol),
    textShaper: container.resolve<TextShaper>(TextShaper.symbol),
    commands: container.resolve<SheetCommandBus>(SheetCommandBus.symbol),
    references: container.hasBinding(FormulaReferencePickService.symbol)
      ? container.resolve<FormulaReferencePickService>(FormulaReferencePickService.symbol)
      : undefined,
  });
  container.registerInstance(SheetCellEditorView.symbol, view);
  container.resolve<ViewExtensionRegistry<SearCoreSheet, CellProperties>>(ViewExtensionRegistry.symbol).register(view);
}
