import { Platform } from '@searsuite/sear-foundation-platform';
import { ConfigEngine } from '@searsuite/sear-assembly-config';
import { PluginManager } from '@searsuite/sear-assembly-plugin';
import { type Container, Scope } from '@searsuite/sear-foundation-di';
import { CoordinateTransformer, RenderContext } from '@searsuite/sear-render-context';
import { registerPresentationInfrastructure, registerViewportScroll } from '../PresentationInfrastructure';
import { DocRenderEngine, RenderEngine } from '@searsuite/sear-render-engine';
import { EventEngine, EventRegistrar } from '@searsuite/sear-render-event-engine';
import type { EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { type NodeProperties } from '@searsuite/sear-render-node';
import type { ScrollManager } from '@searsuite/sear-render-scroll';
import {
  DirtyRenderStrategy,
  EventRenderStrategy,
  HitRenderStrategy,
  IncrementalRenderPolicy,
  OverlayRenderStrategy,
  RasterCopyExecutor,
  RenderStrategyManager,
  ScreenRenderStrategy,
  StickyRenderStrategy,
} from '@searsuite/sear-render-strategy';

import { createHostTextShaper, TextMeasurementManager, TextShaper } from '@searsuite/sear-render-metrics';
import { type DocEditorAdapters, type DocEditorViewport } from './createDocEditor';
import { createDocFontDescriptor } from './createDocFontDescriptor';
import { DocVirtualLayoutStore } from './DocVirtualLayoutStore';

/** Runtime services assembled after Doc base services and host environment values are available. */
export interface DocRuntime {
  /** Render contexts for visible, off-screen, and hit-test layers. */
  readonly renderContexts: {
    readonly main: RenderContext;
    readonly offScreen: RenderContext;
    readonly hit: RenderContext;
  };
  /** Closes infrastructure registration after the last feature starts. */
  readonly sealPresentation: (assertWrite: () => void) => void;
  /** Scroll manager coordinating document viewport state. */
  readonly scrollManager: ScrollManager;
  /** Document render engine populated with the shared Sheet-like strategy chain. */
  readonly renderEngine: DocRenderEngine;
  /** Event pipeline and hit-testing facade for document interactions. */
  readonly eventEngine: EventEngine<NodeProperties>;
  /** Event registrar selected explicitly by the visual host. */
  readonly eventRegistrar: EventRegistrar;
  /** Document plugin manager populated by feature registration. */
  readonly pluginManager: PluginManager;
}

/** Registers render, input, scroll, command, and plugin runtime services for Doc. */
export function registerDocRuntime(
  container: Container,
  adapters: DocEditorAdapters,
  viewport: DocEditorViewport,
  lifecycle: EditorLifecycleStack,
  renderOnly = false,
): DocRuntime {
  const configEngine = container.resolve<ConfigEngine>(ConfigEngine.symbol);
  const defaultConfig = configEngine.getDefaultConfig();
  const font = createDocFontDescriptor(defaultConfig);
  const devicePixelRatio = defaultConfig.devicePixelRatio;
  const renderContext = adapters.createRenderContext(container.resolve<Platform>(Platform.symbol));
  DocRenderEngine.initializeSurface(renderContext, viewport, devicePixelRatio, font);

  const offScreenRenderContext = renderContext.cloneNode();
  DocRenderEngine.initializeSurface(offScreenRenderContext, viewport, devicePixelRatio, font);

  const hitRenderContext = renderContext.createHitNode();
  DocRenderEngine.initializeSurface(hitRenderContext, viewport, devicePixelRatio, font);

  container.registerInstance(RenderContext.symbol, renderContext);
  if (!container.hasBinding(TextShaper.symbol)) {
    const textShaper = createHostTextShaper(adapters, renderContext);
    container.registerInstance(TextShaper.symbol, textShaper);
  }
  container.registerFactory(
    TextMeasurementManager.symbol,
    () => new TextMeasurementManager(container.resolve<TextShaper>(TextShaper.symbol)),
    Scope.Singleton,
  );
  container.registerInstance(RenderContext.offScreenSymbol, offScreenRenderContext);
  container.registerInstance(RenderContext.hitSymbol, hitRenderContext);
  const sealPresentation = registerPresentationInfrastructure(container, lifecycle, renderContext.getRoot(), { adapters, renderOnly });
  const { scrollManager } = registerViewportScroll(container, viewport, adapters, renderOnly);
  container.register(CoordinateTransformer.symbol, CoordinateTransformer, Scope.Singleton);
  container.register(RenderStrategyManager.symbol, RenderStrategyManager, Scope.Singleton);
  container.register(RasterCopyExecutor.symbol, RasterCopyExecutor, Scope.Singleton);
  container.register(IncrementalRenderPolicy.symbol, IncrementalRenderPolicy, Scope.Singleton);
  container.register(ScreenRenderStrategy.symbol, ScreenRenderStrategy, Scope.Singleton);
  container.register(DocVirtualLayoutStore.symbol, DocVirtualLayoutStore, Scope.Singleton);
  container.register(DirtyRenderStrategy.symbol, DirtyRenderStrategy, Scope.Singleton);
  container.register(StickyRenderStrategy.symbol, StickyRenderStrategy, Scope.Singleton);
  container.register(OverlayRenderStrategy.symbol, OverlayRenderStrategy, Scope.Singleton);
  container.register(DocRenderEngine.symbol, DocRenderEngine, Scope.Singleton);
  container.registerFactory(
    RenderEngine.symbol,
    () => container.resolve<DocRenderEngine>(DocRenderEngine.symbol),
    Scope.Singleton,
  );
  container.register(EventRenderStrategy.symbol, EventRenderStrategy, Scope.Singleton);
  container.register(HitRenderStrategy.symbol, HitRenderStrategy, Scope.Singleton);
  if (!container.hasBinding(EventRegistrar.symbol))
    container.register(EventRegistrar.symbol, adapters.eventRegistrar, Scope.Singleton);
  container.register(EventEngine.symbol, EventEngine, Scope.Singleton);

  const eventEngine = container.resolve<EventEngine<NodeProperties>>(EventEngine.symbol);
  const eventRegistrar = container.resolve<EventRegistrar>(EventRegistrar.symbol);

  return {
    sealPresentation,
    renderContexts: {
      main: renderContext,
      offScreen: offScreenRenderContext,
      hit: hitRenderContext,
    },
    scrollManager,
    renderEngine: container.resolve<DocRenderEngine>(DocRenderEngine.symbol),
    eventEngine,
    eventRegistrar,
    pluginManager: container.resolve<PluginManager>(PluginManager.symbol),
  };
}
