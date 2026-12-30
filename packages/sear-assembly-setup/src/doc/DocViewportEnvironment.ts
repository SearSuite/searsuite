import { ConfigEngine } from '@searsuite/sear-assembly-config';
import { DocCommandBus } from '@searsuite/sear-assembly-commands';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform } from '@searsuite/sear-foundation-platform';
import { RenderContext } from '@searsuite/sear-render-context';
import { DocRenderEngine } from '@searsuite/sear-render-engine';
import { ScrollManager, ViewportPlugin } from '@searsuite/sear-render-scroll';

import { type DocEditorContentRect, type DocEditorViewport } from './createDocEditor';
import {
  type DocEditorRuntimeConfiguration,
  DocEditorRuntimeConfigurationSymbol,
} from './DocEditorRuntimeConfiguration';
import { DocEditorLifecycleState } from './DocEditorLifecycleState';
import { ResizeDocViewportCommand } from './DocViewportCommands';
import { type DocVerticalViewportAnchor } from './DocVirtualLayoutSupport';

/** Owns standalone document root geometry, viewport state, and host resize observation. */
@Injectable()
export class DocViewportEnvironment {
  readonly #configuration: DocEditorRuntimeConfiguration;
  readonly #configEngine: ConfigEngine;
  readonly #platform: Platform;
  readonly #viewport: ViewportPlugin;
  readonly #renderContext: RenderContext;
  readonly #renderEngine: DocRenderEngine;
  readonly #scrollManager: ScrollManager;
  readonly #lifecycle: DocEditorLifecycleState;

  /** DI token for resolving the document viewport environment. */
  public static readonly symbol = Symbol.for('DocViewportEnvironment');

  #currentViewport: DocEditorViewport;
  #currentContentRect: DocEditorContentRect;
  #disposeResize: (() => void) | null = null;
  readonly #commands: DocCommandBus;
  #teardownToken: object | undefined;
  #destroyed = false;
  #pendingZoomScroll: { x: number; verticalAnchor?: DocVerticalViewportAnchor } | null = null;

  /** Reserves viewport cleanup and scroll disconnection for the editor owner. */
  public enforceTeardownBoundary(ownerToken: object): void {
    if (this.#teardownToken) throw new SearError('Doc viewport teardown boundary is already installed.');
    this.#teardownToken = ownerToken;
    this.#scrollManager.enforceTeardownBoundary(ownerToken);
  }

  /** Creates a viewport environment for one document editor instance. */
  public constructor(
    @Inject(DocEditorRuntimeConfigurationSymbol)
    configuration: DocEditorRuntimeConfiguration,
    @Inject(ConfigEngine.symbol)
    configEngine: ConfigEngine,
    @Inject(Platform.symbol)
    platform: Platform,
    @Inject(RenderContext.symbol)
    renderContext: RenderContext,
    @Inject(DocRenderEngine.symbol)
    renderEngine: DocRenderEngine,
    @Inject(ScrollManager.symbol)
    scrollManager: ScrollManager,
    @Inject(DocCommandBus.symbol)
    commands: DocCommandBus,
    @Inject(DocEditorLifecycleState.symbol)
    lifecycle: DocEditorLifecycleState,
    @Inject(ViewportPlugin.symbol)
    viewport: ViewportPlugin,
  ) {
    this.#configuration = configuration;
    this.#configEngine = configEngine;
    this.#platform = platform;
    this.#viewport = viewport;
    this.#renderContext = renderContext;
    this.#renderEngine = renderEngine;
    this.#scrollManager = scrollManager;
    this.#lifecycle = lifecycle;
    this.#commands = commands;
    this.#currentViewport = { ...configuration.initialViewport };
    this.#currentContentRect = { ...configuration.resolveContentRect(this.getViewport()) };
  }

  /** Starts observing root resize changes. */
  public start(): void {
    if (this.#destroyed) throw new SearError('Doc viewport environment has been destroyed.');
    if (this.#disposeResize) return;
    this.#disposeResize = this.#viewport.register({
      key: DocViewportEnvironment.symbol,
      priority: 0,
      current: () => this.#currentViewport,
      resize: (size) => this.#handleResize(size),
    });
  }

  /** Stops observing root resize changes and disconnects scroll publishers. */
  public destroy(ownerToken?: object): void {
    if (this.#destroyed) return;
    if (this.#teardownToken && ownerToken !== this.#teardownToken) {
      throw new SearError('Doc viewport cleanup requires its editor owner.');
    }
    this.#destroyed = true;
    this.#disposeResize?.();
    this.#disposeResize = null;
    this.#scrollManager.destroy(ownerToken);
  }

  /** Returns the render root that receives pointer events. */
  public getRoot(): unknown {
    return this.#renderContext.getRoot();
  }

  /** Returns the current viewport model. */
  public getViewport(): DocEditorViewport {
    const scale = this.getViewScale();
    return { width: this.#currentViewport.width / scale, height: this.#currentViewport.height / scale };
  }

  /** Reads the local display scale independently of raster density. */
  public getViewScale(): number {
    return this.#renderContext.getViewScale();
  }

  /** Returns the current editable content rectangle. */
  public getContentRect(): DocEditorContentRect {
    return { ...this.#currentContentRect };
  }

  /** Applies display zoom and resolves text layout from the new logical viewport. */
  public applyViewScale(scale: number): void {
    if (!this.#commands.isExecuting()) throw new SearError('Doc zoom must run through editor.commands.run(...).');
    const previous = this.getViewport();
    const scroll = this.#scrollManager.getState();
    const previousContentY = this.#currentContentRect.y;
    this.#renderEngine.setViewScale(scale);
    const viewport = this.getViewport();
    this.#currentContentRect = { ...this.#configuration.resolveContentRect(viewport) };
    this.#pendingZoomScroll = {
      x: scroll.x === 0 ? 0 : scroll.x + (previous.width - viewport.width) / 2,
      ...(scroll.y > 0
        ? {
            verticalAnchor: {
              documentY: Math.max(0, scroll.y + previous.height / 2 - previousContentY),
              viewportY: viewport.height / 2 - this.#currentContentRect.y,
            },
          }
        : {}),
    };
    this.#scrollManager.resize(viewport.width, viewport.height);
  }

  /** Consumes the pending zoom position for the next layout pass. */
  public takePendingZoomScroll(): { x: number; verticalAnchor?: DocVerticalViewportAnchor } | null {
    if (!this.#commands.isExecuting()) throw new SearError('Doc zoom must run through editor.commands.run(...).');
    const pending = this.#pendingZoomScroll;
    this.#pendingZoomScroll = null;
    return pending;
  }

  /** Resolves render-root offset in host-view coordinates. */
  public readRootViewOffset(): { x: number; y: number } {
    return this.#platform.readViewOffset(this.getRoot());
  }

  /** Applies a command-owned viewport resize local action. */
  public applyViewportResize(size: DocEditorViewport): void {
    if (!this.#commands.isExecuting()) {
      throw new SearError('Doc viewport changes must run through editor.commands.run(...).');
    }
    this.#currentViewport = { width: size.width, height: size.height };
    this.#renderEngine.resize(
      this.#currentViewport.width,
      this.#currentViewport.height,
      size.rasterScale ?? this.#configEngine.getDefaultConfig().devicePixelRatio,
    );
    const viewport = this.getViewport();
    this.#currentContentRect = { ...this.#configuration.resolveContentRect(viewport) };
    this.#scrollManager.resize(viewport.width, viewport.height);
  }

  #handleResize(size: DocEditorViewport): void {
    if (this.#lifecycle.isDestroyed()) return;
    this.#commands.run(ResizeDocViewportCommand, size);
  }
}
