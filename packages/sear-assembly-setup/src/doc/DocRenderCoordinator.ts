import { type ViewExtension } from '@searsuite/sear-render-event-engine';
import {
  SearCoreDoc,
  type DocRenderLayoutState,
  type DocRenderOperation,
  type DocRenderRequest,
  type DocRenderOperations,
} from '@searsuite/sear-assembly-core';
import { warnIfOutsideCommandExecution } from '@searsuite/sear-assembly-plugin';
import { DocCommandBus, DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { ConfigEngine } from '@searsuite/sear-assembly-config';

import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { SearError } from '@searsuite/sear-foundation-error';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { CoordinateTransformer, RenderContext } from '@searsuite/sear-render-context';
import { PointerPlugin } from '@searsuite/sear-render-cursor';
import { DocRenderEngine } from '@searsuite/sear-render-engine';
import { TextInput } from '@searsuite/sear-render-input';
import { SceneGraph, type RichTextRenderNodeProperties } from '@searsuite/sear-render-node';
import { RenderInvalidationPlugin, ScrollManager, type RenderInvalidation } from '@searsuite/sear-render-scroll';
import {
  BlockRasterCopyPlan,
  IncrementalRenderDecisionReason,
  IncrementalRenderPolicy,
  type BlockRasterCopyCandidate,
  type IncrementalRenderCandidate,
  type IncrementalRenderDecision,
} from '@searsuite/sear-render-strategy';

import { DocInputBindingRegistry } from './DocInputBindingRegistry';
import { DocEditorLifecycleState } from './DocEditorLifecycleState';
import {
  type DocEditorRuntimeConfiguration,
  DocEditorRuntimeConfigurationSymbol,
} from './DocEditorRuntimeConfiguration';
import { type DocEditorContentRect, type DocEditorViewport } from './createDocEditor';
import { DocRenderLayoutService, type DocRenderLayout } from './DocRenderLayoutService';
import { type DocBlockRenderDebugSnapshot } from './DocVirtualLayoutStore';
import { DocViewportEnvironment } from './DocViewportEnvironment';
import { RenderDocViewportCommand } from './DocViewportCommands';
import { createDocFontDescriptor } from './createDocFontDescriptor';
import { readDocBlockMoveProjection } from './runtimePlugin/blockInteraction/DocBlockMovePreview';
import { DocSceneProjectionKey } from './DocViewKeys';
import { type DocBlockBounds } from './DocViewQueries';

/** Owns layout snapshots, text-input placement, and render pass execution. */
@Injectable()
export class DocRenderCoordinator {
  readonly #searCoreDoc: SearCoreDoc;
  readonly #renderEngine: DocRenderEngine;
  readonly #renderContext: RenderContext;
  readonly #sceneGraph: SceneGraph<RichTextRenderNodeProperties>;
  readonly #textInput: TextInput;
  readonly #scrollManager: ScrollManager;
  readonly #viewportEnvironment: DocViewportEnvironment;
  readonly #renderLayouts: DocRenderLayoutService;
  readonly #configuration: DocEditorRuntimeConfiguration;
  readonly #configEngine: ConfigEngine;
  readonly #lifecycle: DocEditorLifecycleState;
  readonly #platform: Platform;
  readonly #commands: DocCommandBus;
  readonly #incrementalRenderPolicy: IncrementalRenderPolicy;
  readonly #coordinates: CoordinateTransformer;
  readonly #pointer: PointerPlugin;
  readonly #inputBindings: DocInputBindingRegistry;
  readonly #queries: DocQueryRegistry;

  /** DI token for resolving the render coordinator. */
  public static readonly symbol = Symbol.for('DocRenderCoordinator');

  #stopScrollReRender: (() => void) | null = null;
  readonly #frames: RenderInvalidation;
  readonly #pendingRequests = new Map<string, DocRenderRequest>();
  #scrollPending = false;
  #paintPending = false;
  #contentPrepared = false;
  #projectedBlockOrder = false;
  #recordPaintedFrame: (() => void) | undefined;
  #teardownToken: object | undefined;
  #destroyed = false;
  #bound = false;

  /** Projects materialized block bounds for editor-local controls. */
  public readBlockBounds(): readonly DocBlockBounds[] {
    const layout = this.#searCoreDoc.getDocRenderLayoutState();
    if (!layout) return [];
    const scale = this.#renderContext.getViewScale();
    return layout.visibleBlocks.map((block) => {
      const point = this.#coordinates.worldToView({
        x: layout.documentRect.x + block.rect.x,
        y: layout.documentRect.y + block.rect.y,
      });
      const rect = { ...point, width: block.rect.width * scale, height: block.rect.height * scale };
      if (block.handles?.length) {
        const children = block.handles.map((child) => ({
          index: block.index, id: child.id, path: child.path,
          rect: { x: point.x + child.x * scale, y: point.y + child.y * scale,
            width: child.width * scale, height: child.height * scale },
          firstLineCenterY: point.y + child.centerY * scale,
        }));
        return { index: block.index, id: block.id, rect, children };
      }
      const first = block.lineStart < block.lineEnd ? layout.layoutCache.snapshot.lines[block.lineStart] : undefined;
      // Direct text runs have a [block, run] path. A nested cell belongs to its own text container.
      if (!first || first.textNodePath.length !== 2) return { index: block.index, id: block.id, rect };
      const descent = first.fontDescent ?? Math.max(0, first.height - first.fontAscent);
      const center = first.y + (descent - first.fontAscent) / 2;
      return { index: block.index, id: block.id, rect, firstLineCenterY: point.y + (center - block.rect.y) * scale };
    });
  }

  /** Reserves render subscription cleanup for the editor owner. */
  public enforceTeardownBoundary(ownerToken: object): void {
    if (this.#teardownToken) throw new SearError('Doc render teardown boundary is already installed.');
    this.#teardownToken = ownerToken;
  }

  /** Creates a render coordinator for one document editor instance. */
  public constructor(
    @Inject(SearCoreDoc.symbol)
    searCoreDoc: SearCoreDoc,
    @Inject(DocRenderEngine.symbol)
    renderEngine: DocRenderEngine,
    @Inject(RenderContext.symbol)
    renderContext: RenderContext,
    @Inject(SceneGraph.symbol)
    sceneGraph: SceneGraph<RichTextRenderNodeProperties>,
    @Inject(TextInput.symbol)
    textInput: TextInput,
    @Inject(ScrollManager.symbol)
    scrollManager: ScrollManager,
    @Inject(DocViewportEnvironment.symbol)
    viewportEnvironment: DocViewportEnvironment,
    @Inject(DocRenderLayoutService.symbol)
    renderLayouts: DocRenderLayoutService,
    @Inject(DocEditorRuntimeConfigurationSymbol)
    configuration: DocEditorRuntimeConfiguration,
    @Inject(ConfigEngine.symbol)
    configEngine: ConfigEngine,
    @Inject(DocEditorLifecycleState.symbol)
    lifecycle: DocEditorLifecycleState,
    @Inject(Platform.symbol)
    platform: Platform,
    @Inject(DocCommandBus.symbol)
    commands: DocCommandBus,
    @Inject(IncrementalRenderPolicy.symbol)
    incrementalRenderPolicy: IncrementalRenderPolicy,
    @Inject(CoordinateTransformer.symbol)
    coordinates: CoordinateTransformer,
    @Inject(PointerPlugin.symbol)
    pointer: PointerPlugin,
    @Inject(DocInputBindingRegistry.symbol)
    inputBindings: DocInputBindingRegistry,
    @Inject(DocQueryRegistry.symbol)
    queries: DocQueryRegistry,
    @Inject(RenderInvalidationPlugin.symbol)
    invalidation: RenderInvalidationPlugin,
  ) {
    this.#searCoreDoc = searCoreDoc;
    this.#renderEngine = renderEngine;
    this.#renderContext = renderContext;
    this.#sceneGraph = sceneGraph;
    this.#textInput = textInput;
    this.#scrollManager = scrollManager;
    this.#viewportEnvironment = viewportEnvironment;
    this.#renderLayouts = renderLayouts;
    this.#configuration = configuration;
    this.#configEngine = configEngine;
    this.#lifecycle = lifecycle;
    this.#platform = platform;
    this.#commands = commands;
    this.#incrementalRenderPolicy = incrementalRenderPolicy;
    this.#coordinates = coordinates;
    this.#pointer = pointer;
    this.#inputBindings = inputBindings;
    this.#queries = queries;
    this.#frames = invalidation.register({
      key: DocRenderCoordinator.symbol,
      priority: 0,
      render: () => {
        if (!this.#lifecycle.isDestroyed()) this.#commands.run(RenderDocViewportCommand, undefined);
      },
    });
  }

  /** Binds Core render requests and scroll updates to document plugin-node refresh plus render(stage). */
  public bind(): void {
    if (this.#destroyed) throw new SearError('Doc render coordinator has been destroyed.');
    if (this.#bound) return;
    this.#bound = true;
    this.#updateViewport();
    this.#searCoreDoc.bindDocRenderRequestHandler(this.#renderDocumentRequests.bind(this));
    this.#stopScrollReRender = this.#scrollManager.subscribeScroll(this.#handleScrollReRender.bind(this), true);
  }

  /** Releases scroll-triggered subscriptions and pending animation work owned by this coordinator. */
  public destroy(ownerToken?: object): void {
    if (this.#destroyed) return;
    if (this.#teardownToken && ownerToken !== this.#teardownToken) {
      throw new SearError('Doc render cleanup requires its editor owner.');
    }
    this.#destroyed = true;
    this.#stopScrollReRender?.();
    this.#stopScrollReRender = null;
    this.#frames.dispose();
    this.#pendingRequests.clear();
    this.#scrollPending = false;
    this.#paintPending = false;
    this.#contentPrepared = false;
    this.#recordPaintedFrame = undefined;
  }

  /** Invalidates cached layout state owned by the render coordinator. */
  public resetLayoutCache(): void {
    if (!this.#commands.isExecuting())
      throw new SearError('Doc layout changes must run through editor.commands.run(...).');
    this.#renderLayouts.reset();
  }

  /** Consumes accumulated document render requests inside the owning command boundary. */
  public renderViewportScrollFrame(): boolean {
    if (!this.#commands.isExecuting()) throw new SearError('Doc rendering must run through editor.commands.run(...).');
    warnIfOutsideCommandExecution('DocRenderCoordinator.renderViewportScrollFrame');
    this.#frames.cancel();
    const requests = this.#takePendingRequests();
    const preparesContent = requests.length > 0 && !this.#canDeferRequests(requests);
    // A content request prepares the latest viewport itself, including any intervening scroll.
    if (!preparesContent && (this.#scrollPending || (!this.#paintPending && !requests.length))) this.#renderScrollFrame();
    if (requests.length) this.#prepareDocumentRequests(requests);
    if (!this.#paintPending) return false;
    const recordPaintedFrame = this.#recordPaintedFrame;
    this.#paintPending = false;
    this.#contentPrepared = false;
    this.#recordPaintedFrame = undefined;
    this.#pointer.refresh();
    this.#renderEngine.render(this.#sceneGraph);
    recordPaintedFrame?.();
    this.#searCoreDoc.eventEngine?.renderHitOnNextFrame(this.#sceneGraph);
    return true;
  }

  #renderDocumentRequests(requests: readonly DocRenderRequest[]): void {
    // Layout-dependent requests update shared geometry before hit testing or navigation resumes.
    if (this.#canDeferRequests(requests)) {
      for (const request of requests) this.#pendingRequests.set(request.projectionKey!.key, request);
    } else {
      this.#prepareDocumentRequests([...this.#takePendingRequests(), ...requests]);
    }
    this.#frames.request();
  }

  #canDeferRequests(requests: readonly DocRenderRequest[]): boolean {
    if (!requests.length || requests.some((request) => !request.projectionKey ||
      request.renderOperations === null || request.renderOperations?.length)) return false;
    const interaction = requests.filter((request) => request.projectionKey?.key !== DocSceneProjectionKey.key);
    return !interaction.length || !!this.#createInteractionPluginKeySet(interaction);
  }

  #takePendingRequests(): DocRenderRequest[] {
    const requests = [...this.#pendingRequests.values()];
    this.#pendingRequests.clear();
    return requests;
  }

  #prepareDocumentRequests(requests: readonly DocRenderRequest[]): void {
    if (this.#canDeferRequests(requests) && requests.some(({ projectionKey }) => projectionKey?.key === DocSceneProjectionKey.key)) {
      const interaction = requests.filter(({ projectionKey }) => projectionKey?.key !== DocSceneProjectionKey.key);
      if ((!interaction.length || this.#renderInteractionRequests(interaction)) && this.#refreshSceneProjection()) return;
    }
    if (this.#renderInteractionRequests(requests)) return;
    this.#renderContentFrame(requests);
  }

  #refreshSceneProjection(): boolean {
    if (!this.#searCoreDoc.getDocRenderLayoutState() || this.#lifecycle.isDestroyed()) return false;
    const projection = readDocBlockMoveProjection(this.#queries);
    this.#projectedBlockOrder = !!projection;
    this.#renderEngine.setBlockRasterCopyPlan(null);
    this.#renderEngine.invalidateScreenCache();
    this.#refreshAllPluginNodes(true, false);
    this.#recordPaintedFrame = undefined;
    this.#paintPending = true;
    if (projection?.animating) this.#scheduleSceneProjection();
    return true;
  }

  #scheduleSceneProjection(): void {
    this.#pendingRequests.set(DocSceneProjectionKey.key, { projectionKey: DocSceneProjectionKey });
    this.#frames.request();
  }

  #renderContentFrame(requests: readonly DocRenderRequest[]): boolean {
    return this.#renderFrame({
      markSceneDirty: true,
      reuseLayout: false,
      renderOperations: collectRequestedRenderOperations(requests),
    });
  }

  #renderScrollFrame(): boolean {
    return this.#renderFrame({ markSceneDirty: false, reuseLayout: true, renderOperations: EMPTY_RENDER_OPERATIONS });
  }

  #renderInteractionRequests(requests: readonly DocRenderRequest[]): boolean {
    const requestedPluginKeys = this.#createInteractionPluginKeySet(requests);
    if (!requestedPluginKeys) return false;
    if (this.#lifecycle.isDestroyed()) return false;
    this.#updateViewport();
    const currentContentRect = this.#viewportEnvironment.getContentRect();
    const currentViewport = this.#viewportEnvironment.getViewport();
    const layout = this.#renderLayouts.refreshInteractionLayout(currentContentRect, currentViewport);
    if (!layout) return false;
    if (this.#renderLayouts.revealChangedCaret(currentContentRect, currentViewport)) return false;
    const blockRender = this.#contentPrepared ? this.#searCoreDoc.getDocRenderLayoutState()?.blockRender : undefined;
    this.#searCoreDoc.setDocRenderLayoutState(this.#createRenderLayoutState(layout, currentContentRect, blockRender));
    this.#refreshRequestedPluginNodes(requestedPluginKeys, true);
    this.#updateTextInputPosition(layout.cursorX, layout.cursorY, layout.composingCaretPixelOffset);
    this.#paintPending = true;
    return true;
  }

  #renderFrame(options: {
    readonly markSceneDirty: boolean;
    readonly reuseLayout: boolean;
    readonly renderOperations: DocRenderOperations;
  }): boolean {
    if (this.#lifecycle.isDestroyed()) return false;
    this.#updateViewport();
    const currentContentRect = this.#viewportEnvironment.getContentRect();
    const currentViewport = this.#viewportEnvironment.getViewport();
    const prepareMode = options.reuseLayout ? 'viewport' : 'full';
    const prepareStart = this.#platform.now();
    let layout = options.reuseLayout
      ? this.#renderLayouts.prepareViewportLayout(currentContentRect, currentViewport)
      : this.#renderLayouts.prepareRenderLayout(currentContentRect, currentViewport, options.renderOperations);
    if (!options.reuseLayout && this.#renderLayouts.revealChangedCaret(currentContentRect, currentViewport)) {
      layout = this.#renderLayouts.prepareRenderLayout(currentContentRect, currentViewport);
    }
    const layoutScroll = this.#scrollManager.getState();
    this.#renderLayouts.recordRenderPrepareTiming(prepareMode, this.#platform.now() - prepareStart);
    const frameLayout = { ...layout, blockLayoutDiff: layout.blockLayoutDiff.forBlocks(layout.visibleBlocks) };
    const contentViews = this.#searCoreDoc.getViewExtensions().getAll().filter((view) => view.requiresDocumentLayout);
    const canReuseBlocks = contentViews.length > 0 && contentViews.every((view) => view.retainsDocumentBlocks);
    const alreadyPrepared = this.#contentPrepared;
    const projection = readDocBlockMoveProjection(this.#queries);
    const projectedBlockOrder = !!projection;
    const projectionChangesPixels = this.#projectedBlockOrder || projectedBlockOrder;
    this.#projectedBlockOrder = projectedBlockOrder;
    const blockRasterCopy = options.reuseLayout || !canReuseBlocks || alreadyPrepared || projectionChangesPixels
      ? NO_INCREMENTAL_RENDER_PLAN
      : this.#resolveBlockRasterCopyPlan(frameLayout, currentViewport);
    this.#renderEngine.setBlockRasterCopyPlan(blockRasterCopy.plan);
    // A second prepared document layout has no corresponding raster yet.
    // Repaint the final viewport once instead of copying from an intermediate layout.
    if (alreadyPrepared || projectionChangesPixels) this.#renderEngine.invalidateScreenCache();
    // A structural edit without reusable pixels should paint the viewport once, not replay overlapping dirty blocks.
    if (
      !options.reuseLayout &&
      !blockRasterCopy.plan &&
      frameLayout.blockLayoutDiff.getChangedEntries().some(({ status }) => status === 'added' || status === 'removed')
    ) {
      this.#renderEngine.invalidateScreenCache();
    }
    const expectedFrameMode = options.reuseLayout ? 'scroll' : blockRasterCopy.plan ? 'block-copy' : 'full';
    this.#searCoreDoc.setDocRenderLayoutState(
      this.#createRenderLayoutState(
        layout,
        currentContentRect,
        createBlockRenderDebugSnapshot(
          frameLayout,
          blockRasterCopy.plan,
          expectedFrameMode,
          blockRasterCopy.decision,
          blockRasterCopy.candidate,
        ),
      ),
    );
    this.#refreshAllPluginNodes(options.markSceneDirty, blockRasterCopy.plan !== null);
    if (projection?.animating) this.#scheduleSceneProjection();

    this.#updateTextInputPosition(layout.cursorX, layout.cursorY, layout.composingCaretPixelOffset);
    this.#paintPending = true;
    this.#contentPrepared = true;
    // Layout already represents this committed viewport, even though painting waits for its frame.
    if (this.#scrollManager.getState() === layoutScroll) this.#scrollPending = false;
    this.#recordPaintedFrame = () => this.#renderLayouts.recordBlockRenderDebugSnapshot(
      createBlockRenderDebugSnapshot(
        frameLayout,
        blockRasterCopy.plan,
        this.#renderEngine.getLastScreenRenderMode() ?? 'skipped',
        blockRasterCopy.decision,
        blockRasterCopy.candidate,
      ),
    );
    return true;
  }

  #refreshAllPluginNodes(markDirty: boolean, useBlockRasterCopy: boolean): void {
    const coordinator = this;
    function refreshDocPluginNodes(plugin: ViewExtension<SearCoreDoc, RichTextRenderNodeProperties>): void {
      coordinator.#refreshPluginNodes(plugin, markDirty, useBlockRasterCopy);
    }
    this.#searCoreDoc.getViewExtensions().forEach(refreshDocPluginNodes);
  }

  #refreshPluginNodes(
    plugin: ViewExtension<SearCoreDoc, RichTextRenderNodeProperties>,
    markDirty: boolean,
    useBlockRasterCopy: boolean = false,
  ): void {
    const shapes = plugin.render?.(this.#searCoreDoc) || [];
    if (plugin.retainsDocumentBlocks && (!markDirty || useBlockRasterCopy)) {
      const layout = this.#searCoreDoc.getDocRenderLayoutState();
      const changedBlockKeys = useBlockRasterCopy
        ? new Set(
            layout?.blockLayoutDiff
              .forBlocks(layout.visibleBlocks)
              .getChangedEntries()
              .map((entry) => entry.id) ?? [],
          )
        : new Set<string>();
      const reconcileOptions = {
        markDirty: useBlockRasterCopy ? false : markDirty,
        retainExisting: true,
        updateRetainedGeometry: true,
        replaceRetainedGeometryChanged: true,
        ...(changedBlockKeys.size > 0 ? { replaceRetainedKeys: changedBlockKeys } : {}),
      };
      this.#sceneGraph.reconcilePluginNodes(plugin.key.key, shapes, reconcileOptions);
      return;
    }
    this.#sceneGraph.addPluginNode(plugin.key.key, shapes, { markDirty });
  }

  #refreshRequestedPluginNodes(requestedPluginKeys: ReadonlySet<string>, markDirty: boolean): void {
    const coordinator = this;
    function refreshRequestedDocPluginNodes(plugin: ViewExtension<SearCoreDoc, RichTextRenderNodeProperties>): void {
      if (requestedPluginKeys.has(plugin.key.key)) coordinator.#refreshPluginNodes(plugin, markDirty);
    }
    this.#searCoreDoc.getViewExtensions().forEach(refreshRequestedDocPluginNodes);
  }

  #createInteractionPluginKeySet(requests: readonly DocRenderRequest[]): ReadonlySet<string> | null {
    if (requests.length === 0) return null;
    const requestedPluginKeys = new Set<string>();
    for (const request of requests) {
      const pluginKey = request.projectionKey;
      if (!pluginKey && request.renderOperations?.length === 0) {
        for (const view of this.#searCoreDoc.getViewExtensions().getAll()) {
          if (!view.requiresDocumentLayout) requestedPluginKeys.add(view.key.key);
        }
        continue;
      }
      const view = pluginKey && this.#searCoreDoc.getViewExtensions().get(pluginKey);
      if (!view || view.requiresDocumentLayout) return null;
      requestedPluginKeys.add(pluginKey.key);
    }
    return requestedPluginKeys;
  }

  #createRenderLayoutState(
    layout: DocRenderLayout,
    contentRect: DocEditorContentRect,
    blockRender?: DocBlockRenderDebugSnapshot,
  ): DocRenderLayoutState {
    return {
      viewport: this.#viewportEnvironment.getViewport(),
      contentRect,
      layoutCache: layout.layoutCache,
      blockLayoutDiff: layout.blockLayoutDiff,
      visibleBlocks: layout.visibleBlocks,
      documentRect: layout.documentRect,
      font: createDocFontDescriptor(this.#configEngine.getDefaultConfig()),
      scroll: this.#scrollManager.getState(),
      ...(blockRender ? { blockRender } : {}),
    };
  }

  #resolveBlockRasterCopyPlan(layout: DocRenderLayout, viewport: DocEditorViewport): ResolvedBlockRasterCopyPlan {
    const plan = this.#createBlockRasterCopyPlan(layout, viewport);
    if (!plan) return NO_INCREMENTAL_RENDER_PLAN;
    const candidate = createIncrementalRenderCandidate(plan);
    const decision = this.#incrementalRenderPolicy.evaluate(
      candidate,
      this.#configEngine.getDefaultConfig().incrementalRenderPolicyLimits,
    );
    return {
      plan: decision.accepted ? plan : null,
      decision,
      candidate,
    };
  }

  #createBlockRasterCopyPlan(layout: DocRenderLayout, viewport: DocEditorViewport): BlockRasterCopyPlan | null {
    const shiftedEntries = layout.blockLayoutDiff.getShiftedEntries();
    if (!layout.blockLayoutDiff.hasChanges() || shiftedEntries.length === 0) return null;
    const scrollState = this.#scrollManager.getRenderScrollState();
    const clearWorldRects = createAffectedTailClearRects(layout, viewport, scrollState);
    if (clearWorldRects.length === 0) return null;
    const invalidWorldRects = layout.blockLayoutDiff.getChangedEntries().flatMap((entry) => {
      const rects = [];
      if (entry.current) rects.push(toWorldBlockRenderRect(entry.current, layout.documentRect));
      return rects;
    });
    const copies: BlockRasterCopyCandidate[] = shiftedEntries.flatMap((entry) => {
      if (!entry.previous || !entry.current) return [];
      return [
        {
          source: toWorldBlockRenderRect(entry.previous, layout.documentRect),
          destination: toWorldBlockRenderRect(entry.current, layout.documentRect),
        },
      ];
    });
    return BlockRasterCopyPlan.fromLayoutShift({
      viewport: { x: 0, y: 0, width: viewport.width, height: viewport.height },
      scrollState,
      clearWorldRects,
      copies,
      invalidWorldRects,
    });
  }

  #handleScrollReRender(): void {
    this.#scrollPending = true;
    this.#frames.request();
  }

  #updateViewport(): void {
    const viewport = this.#viewportEnvironment.getViewport();
    this.#renderEngine.setViewport({
      font: createDocFontDescriptor(this.#configEngine.getDefaultConfig()),
      width: viewport.width,
      height: viewport.height,
      contentRect: this.#viewportEnvironment.getContentRect(),
    });
  }

  #updateTextInputPosition(cursorX: number, cursorY: number, composingCaretPixelOffset: number): void {
    const rootOffset = this.#viewportEnvironment.readRootViewOffset();
    const scroll = this.#scrollManager.getState();
    const caret = this.#inputBindings.getEmbeddedInputOwner()?.getCaret?.() ?? {
      x: cursorX + composingCaretPixelOffset,
      y: cursorY,
    };
    const point = this.#coordinates.worldToView(caret, scroll);
    this.#textInput.setPosition(rootOffset.x + point.x, rootOffset.y + point.y);
  }
}

const EMPTY_RENDER_OPERATIONS: DocRenderOperations = [];
const NO_INCREMENTAL_RENDER_DECISION: IncrementalRenderDecision = {
  accepted: false,
  reason: IncrementalRenderDecisionReason.NotCandidate,
};
const NO_INCREMENTAL_RENDER_PLAN: ResolvedBlockRasterCopyPlan = {
  plan: null,
  decision: NO_INCREMENTAL_RENDER_DECISION,
  candidate: null,
};

interface ResolvedBlockRasterCopyPlan {
  readonly plan: BlockRasterCopyPlan | null;
  readonly decision: IncrementalRenderDecision;
  readonly candidate: IncrementalRenderCandidate | null;
}

function collectRequestedRenderOperations(requests: readonly DocRenderRequest[]): DocRenderOperations {
  const renderOperations: DocRenderOperation[] = [];
  for (const request of requests) {
    const requestOperations = request.renderOperations;
    if (requestOperations === null) return null;
    if (requestOperations) renderOperations.push(...requestOperations);
  }
  return renderOperations;
}

function toWorldBlockRenderRect(
  block: { readonly rect: PositionRectProps; readonly flowHeight: number },
  origin: PositionRectProps,
): PositionRectProps {
  return {
    x: origin.x,
    y: origin.y + block.rect.y,
    width: block.rect.width,
    height: Math.max(block.rect.height, block.flowHeight, 1),
  };
}

function createAffectedTailClearRects(
  layout: DocRenderLayout,
  viewport: DocEditorViewport,
  scrollState: { readonly y: number },
): readonly PositionRectProps[] {
  const changedEntries = layout.blockLayoutDiff.getChangedEntries();
  if (changedEntries.length === 0) return [];
  let startY = Number.POSITIVE_INFINITY;
  for (const entry of changedEntries) {
    if (entry.previous) startY = Math.min(startY, toWorldBlockRenderRect(entry.previous, layout.documentRect).y);
    if (entry.current) startY = Math.min(startY, toWorldBlockRenderRect(entry.current, layout.documentRect).y);
  }
  if (!Number.isFinite(startY)) return [];
  const viewportBottom = scrollState.y + viewport.height;
  if (viewportBottom <= startY) return [];
  return [
    {
      x: layout.documentRect.x,
      y: startY,
      width: layout.documentRect.width,
      height: viewportBottom - startY,
    },
  ];
}

function createBlockRenderDebugSnapshot(
  layout: DocRenderLayout,
  blockRasterCopyPlan: BlockRasterCopyPlan | null,
  frameMode: DocBlockRenderDebugSnapshot['frameMode'],
  decision: IncrementalRenderDecision,
  candidate: IncrementalRenderCandidate | null,
): DocBlockRenderDebugSnapshot {
  const changedBlocks = layout.blockLayoutDiff
    .getChangedEntries()
    .flatMap((entry) => (entry.current ? [toWorldBlockRenderRect(entry.current, layout.documentRect)] : []));
  const shiftedBlocks = layout.blockLayoutDiff
    .getShiftedEntries()
    .flatMap((entry) => (entry.current ? [toWorldBlockRenderRect(entry.current, layout.documentRect)] : []));
  const rasterCopies =
    blockRasterCopyPlan?.cacheToViewportCopies.map((copy) => ({
      source: toDebugRect(copy.source),
      destination: toDebugRect(copy.destination),
    })) ?? [];
  return {
    frameMode,
    incrementalRenderAccepted: decision.accepted,
    incrementalRenderReason: decision.reason,
    ...(candidate ? { incrementalRenderCandidate: createIncrementalRenderCandidateDebugMetrics(candidate) } : {}),
    changedBlocks,
    shiftedBlocks,
    reusedBlocks: shiftedBlocks,
    rasterCopies,
    invalidRedrawRects: blockRasterCopyPlan?.invalidWorldRects.map(toDebugRect) ?? changedBlocks,
    copiedPixelArea: rasterCopies.reduce(sumCopyDestinationArea, 0),
    redrawnBlockCount: changedBlocks.length,
    skippedBlockCount: rasterCopies.length,
  };
}

/** Projects render rectangles into plain data for diagnostic observers. */
function toDebugRect({ x, y, width, height }: PositionRectProps): PositionRectProps {
  return { x, y, width, height };
}

function createIncrementalRenderCandidateDebugMetrics(
  candidate: IncrementalRenderCandidate,
): NonNullable<DocBlockRenderDebugSnapshot['incrementalRenderCandidate']> {
  const viewportArea = candidate.viewport.width * candidate.viewport.height;
  return {
    copiedPixelArea: candidate.copiedArea,
    invalidPixelArea: candidate.invalidArea,
    copiedAreaRatio: viewportArea > 0 ? candidate.copiedArea / viewportArea : 0,
    invalidAreaRatio: viewportArea > 0 ? candidate.invalidArea / viewportArea : 0,
    copyCount: candidate.copyCount,
    invalidRectCount: candidate.invalidRectCount,
  };
}

function sumCopyDestinationArea(total: number, copy: BlockRasterCopyPlan['cacheToViewportCopies'][number]): number {
  return total + copy.destination.width * copy.destination.height;
}

function createIncrementalRenderCandidate(plan: BlockRasterCopyPlan): IncrementalRenderCandidate {
  return {
    viewport: plan.viewport,
    copiedArea: plan.cacheToViewportCopies.reduce(sumCopyDestinationArea, 0),
    invalidArea: plan.invalidWorldRects.reduce(sumRectArea, 0),
    copyCount: plan.cacheToViewportCopies.length,
    invalidRectCount: plan.invalidWorldRects.length,
  };
}

function sumRectArea(total: number, rect: Pick<PositionRectProps, 'width' | 'height'>): number {
  return total + rect.width * rect.height;
}
