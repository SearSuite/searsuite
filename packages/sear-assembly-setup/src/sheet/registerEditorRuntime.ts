import { Platform } from '@searsuite/sear-foundation-platform';
import type { EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { TextInput } from '@searsuite/sear-render-input';
import { registerPresentationInfrastructure, registerViewportScroll } from '../PresentationInfrastructure';
import { bindSheetFormulaPriority } from './bindSheetFormulaPriority';

import { ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';

import { SheetCommandBus } from '@searsuite/sear-assembly-commands';
import { type SearCoreSheet } from '@searsuite/sear-assembly-core';

import { Scope, type Container } from '@searsuite/sear-foundation-di';

import { CoordinateTransformer, RenderContext } from '@searsuite/sear-render-context';
import { CoordinateEngine } from '@searsuite/sear-render-coord';
import { SheetRenderEngine } from '@searsuite/sear-render-engine';
import { EventEngine, EventRegistrar } from '@searsuite/sear-render-event-engine';
import {
  NodeFactory,
  RenderCoordinatorManager,
  RendererRegistry,
  SheetCellVisualReaderRegistry,
  SheetNodeFactory,
  SheetRenderCoordinatorManager,
  SheetRendererRegistry,
  type CellProperties,
} from '@searsuite/sear-render-registry';

import { PluginManager, SearFormulaBar, SearToolbar } from '@searsuite/sear-assembly-plugin';
import { createHostTextShaper, TextShaper } from '@searsuite/sear-render-metrics';
import type { ScrollManager, Scroller } from '@searsuite/sear-render-scroll';
import {
  DirtyRenderStrategy,
  EventRenderStrategy,
  HitRenderStrategy,
  OverlayRenderStrategy,
  RasterCopyExecutor,
  RenderStrategyManager,
  ScreenRenderStrategy,
  StickyRenderStrategy,
} from '@searsuite/sear-render-strategy';

import { type SheetEditorAdapters } from './SheetEditorContracts';

import {
  SheetEmbeddedEditor,
  type SheetDocument,
  type SheetEmbeddedEditorContext,
} from '@searsuite/sear-sheet-editor-contract';

/** Runtime services assembled after base services and host adapters are available. */
export interface EditorRuntime {
  /** Render contexts for visible, off-screen, and hit-test layers. */
  readonly renderContexts: {
    readonly main: RenderContext;
    readonly offScreen: RenderContext;
    readonly hit: RenderContext;
  };
  /** Cell renderer registry exposed to plugins and cell definitions. */
  readonly rendererRegistry: SheetRendererRegistry<CellProperties>;
  /** Host scroller adapter instance. */
  readonly scroller: Scroller;
  /** Closes infrastructure registration after the last feature starts. */
  readonly sealPresentation: (assertWrite: () => void) => void;
  /** Scroll manager coordinating sheet viewport state. */
  readonly scrollManager: ScrollManager;
  /** Optional host-provided editor for rich text embedded in Sheet cells. */
  readonly embeddedEditor?: SheetEmbeddedEditor | undefined;
  /** Sheet plugin manager populated by feature registration. */
  readonly pluginManager: PluginManager;
}

/**
 * Registers render contexts, rendering strategies, event services, and command/runtime singletons.
 * @param container - Assembly DI container.
 * @param adapters - Platform adapters supplied by the host.
 * @param viewport - Initial viewport dimensions.
 * @param devicePixelRatio - Raster scale used to initialize render contexts.
 * @returns Runtime services created or resolved during registration.
 */
export function registerEditorRuntime(
  container: Container,
  adapters: SheetEditorAdapters,
  viewport: { width: number; height: number },
  devicePixelRatio: number,
  lifecycle: EditorLifecycleStack,
  renderOnly = false,
): EditorRuntime {
  const pluginManager = container.resolve<PluginManager>(PluginManager.symbol);
  const { renderContext, offScreenRenderContext, hitRenderContext } = adapters.createRenderContexts(container.resolve<Platform>(Platform.symbol));
  renderContext.initialize(devicePixelRatio);
  offScreenRenderContext.initialize(devicePixelRatio);
  hitRenderContext.initialize(devicePixelRatio);
  container.registerInstance(RenderContext.symbol, renderContext);
  container.registerInstance(RenderContext.offScreenSymbol, offScreenRenderContext);
  container.registerInstance(RenderContext.hitSymbol, hitRenderContext);
  if (!container.hasBinding(TextShaper.symbol)) {
    const textShaper = createHostTextShaper(adapters, renderContext);
    container.registerInstance(TextShaper.symbol, textShaper);
  }
  container.registerInstance(NodeFactory.symbol, new SheetNodeFactory());
  const rendererRegistry = new SheetRendererRegistry<CellProperties>();
  container.registerInstance(RendererRegistry.symbol, rendererRegistry);
  container.register(SheetCellVisualReaderRegistry.symbol, SheetCellVisualReaderRegistry, Scope.Singleton);
  container.register(SheetRenderCoordinatorManager.symbol, SheetRenderCoordinatorManager, Scope.Singleton);
  container.registerFactory(
    RenderCoordinatorManager.symbol,
    () => container.resolve(SheetRenderCoordinatorManager.symbol),
    Scope.Singleton,
  );
  const sealPresentation = registerPresentationInfrastructure(container, lifecycle, renderContext.getRenderTarget(), { adapters, renderOnly });
  if (!renderOnly) {
    const textInput = container.resolve<TextInput>(TextInput.symbol);
    lifecycle.add(() => textInput.stopListener());
  }
  const { scroller, scrollManager } = registerViewportScroll(container, viewport, adapters, renderOnly);
  container.register(CoordinateTransformer.symbol, CoordinateTransformer, Scope.Singleton);
  container.register(CoordinateEngine.symbol, CoordinateEngine, Scope.Singleton);
  const embeddedEditor = container.hasBinding(SheetEmbeddedEditor.symbol)
    ? container.resolve<SheetEmbeddedEditor>(SheetEmbeddedEditor.symbol)
    : undefined;
  if (embeddedEditor) {
    const commands = container.resolve<SheetCommandBus>(SheetCommandBus.symbol);
    initializeEmbeddedEditor(embeddedEditor, renderContext, viewport, () => commands.isExecuting());
  }
  container.register(RenderStrategyManager.symbol, RenderStrategyManager, Scope.Singleton);
  container.register(RasterCopyExecutor.symbol, RasterCopyExecutor, Scope.Singleton);
  container.register(ScreenRenderStrategy.symbol, ScreenRenderStrategy, Scope.Singleton);
  container.register(DirtyRenderStrategy.symbol, DirtyRenderStrategy, Scope.Singleton);
  container.register(StickyRenderStrategy.symbol, StickyRenderStrategy, Scope.Singleton);
  container.register(OverlayRenderStrategy.symbol, OverlayRenderStrategy, Scope.Singleton);
  container.register(SheetRenderEngine.symbol, SheetRenderEngine);
  container.register(EventRenderStrategy.symbol, EventRenderStrategy, Scope.Singleton);
  container.register(HitRenderStrategy.symbol, HitRenderStrategy, Scope.Singleton);
  if (!container.hasBinding(EventRegistrar.symbol))
    container.register(EventRegistrar.symbol, adapters.eventRegistrar, Scope.Singleton);
  if (!container.hasBinding(SearToolbar.symbol)) {
    const toolbar = adapters.toolbar;
    if (toolbar) container.register(SearToolbar.symbol, toolbar, Scope.Singleton);
  }
  if (!container.hasBinding(SearFormulaBar.symbol)) {
    const formulaBar = adapters.formulaBar;
    if (formulaBar) container.register(SearFormulaBar.symbol, formulaBar, Scope.Singleton);
  }
  container.register(EventEngine.symbol, EventEngine, Scope.Singleton);
  container.registerBorrowedInstance(ViewExtensionRegistry.symbol, new ViewExtensionRegistry<SearCoreSheet, CellProperties>());
  bindSheetFormulaPriority(container, scrollManager);
  return {
    sealPresentation,
    renderContexts: { main: renderContext, offScreen: offScreenRenderContext, hit: hitRenderContext },
    rendererRegistry,
    scroller,
    scrollManager,
    embeddedEditor,
    pluginManager,
  };
}

/** Starts the host-provided editor once the Sheet render context is ready. */
function initializeEmbeddedEditor(
  editor: SheetEmbeddedEditor,
  renderContext: RenderContext,
  viewport: { width: number; height: number },
  isCommandExecuting: () => boolean,
): void {
  let document: SheetDocument = [];
  const context: SheetEmbeddedEditorContext = {
    renderContext,
    isCommandExecuting,
    geometry: {
      cellRect: { x: 0, y: 0, width: viewport.width, height: viewport.height },
      toLocalPoint: (point) => ({ x: point.x, y: point.y }),
      toSheetPoint: (point) => ({ x: point.x, y: point.y }),
    },
    documentAccessor: {
      read: () => document,
      commit: (nextDocument) => {
        document = [...nextDocument];
      },
    },
  };
  editor.initialize(context);
}
