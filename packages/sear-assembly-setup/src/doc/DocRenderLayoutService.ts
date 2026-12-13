import { DocCommandBus, DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { ConfigEngine } from '@searsuite/sear-assembly-config';
import {
  collectDocReflowBlockIds,
  collectDocRepaintBlockIds,
  DocCursorManager,
  type DocRenderOperations,
} from '@searsuite/sear-assembly-core';
import { DocRuntimeExtensionRegistry } from '@searsuite/sear-assembly-doc';
import { ReadDocCommittedStateQuery, ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import { type RichTextParagraphLayoutDefaults } from '@searsuite/sear-domain-doc';
import {
  DocBlockLayoutDiff,
  DocLayoutCache,
  DocLayoutEngine,
  DocPageMap,
  type DocBlockLayout,
} from '@searsuite/sear-domain-editor';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { PositionRect } from '@searsuite/sear-foundation-rect';
import { type HexColor } from '@searsuite/sear-foundation-utils';
import { RenderContext } from '@searsuite/sear-render-context';
import { Tree } from '@searsuite/sear-render-node';
import { ScrollManager } from '@searsuite/sear-render-scroll';
import { type DocEditorContentRect, type DocEditorViewport } from './createDocEditor';
import { DocViewportEnvironment } from './DocViewportEnvironment';
import { createDocFontDescriptor } from './createDocFontDescriptor';
import {
  DocEditorRuntimeConfigurationSymbol,
  type DocEditorRuntimeConfiguration,
} from './DocEditorRuntimeConfiguration';
import { DocViewRuntimeCapability } from './DocViewCapabilities';
import {
  DocVirtualLayoutStore,
  type DocBlockRenderDebugSnapshot,
  type DocVirtualLayoutSummary,
} from './DocVirtualLayoutStore';
import { lockDocVirtualLayoutSummary } from './lockDocVirtualLayoutSummary';

export type DocVirtualLayoutSummaryListener = (summary: DocVirtualLayoutSummary) => void;
export type DocRenderPrepareMode = 'full' | 'viewport';
const EMPTY_RENDER_OPERATIONS: DocRenderOperations = [];

/** Layout/cache/page-map result exposed to document plugins for one render pass. */
export interface DocRenderLayout {
  /** Latest full-document layout cache. */
  readonly layoutCache: DocLayoutCache;
  /** Block-level diff between the previous and current layout caches. */
  readonly blockLayoutDiff: DocBlockLayoutDiff;
  /** Latest page map derived from the layout cache. */
  readonly pageMap: DocPageMap;
  /** Laid-out blocks selected for plugin-owned render nodes. */
  readonly visibleBlocks: readonly DocBlockLayout[];
  /** Current document layout rectangle in world coordinates. */
  readonly documentRect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  /** Cursor x in world coordinates. */
  readonly cursorX: number;
  /** Cursor y in world coordinates. */
  readonly cursorY: number;
  /** Pixel offset from composing-text start to the IME caret. */
  readonly composingCaretPixelOffset: number;
}

/** Owns Doc layout cache, page map, and viewport range derivation. */
@Injectable()
export class DocRenderLayoutService {
  readonly #queries: DocQueryRegistry;
  readonly #extensions: DocRuntimeExtensionRegistry;
  readonly #renderContext: RenderContext;
  readonly #scrollManager: ScrollManager;
  readonly #sceneTree: Tree<PositionRect<HexColor>>;
  readonly #configuration: DocEditorRuntimeConfiguration;
  readonly #configEngine: ConfigEngine;
  readonly #cursorManager: DocCursorManager;
  readonly #layoutEngine: DocLayoutEngine;
  readonly #virtualLayouts: DocVirtualLayoutStore;
  readonly #commands: DocCommandBus;
  readonly #viewportEnvironment: DocViewportEnvironment;

  /** DI token for resolving the render-layout service. */
  public static readonly symbol = Symbol.for('DocRenderLayoutService');

  #previousContentBoundary: readonly [number, number] | null = null;
  #previousSceneBoundary: readonly [number, number] | null = null;
  readonly #virtualLayoutSummaryListeners = new Set<DocVirtualLayoutSummaryListener>();
  #latestVirtualLayoutSummary: DocVirtualLayoutSummary | null = null;
  #latestRenderLayout: DocRenderLayout | null = null;
  #initialLoadMs: number | null = null;
  #renderedSummaryCount = 0;
  #lastCaretRevealKey: string | null = null;

  /** Creates a render-layout service for one standalone document editor. */
  public constructor(
    @Inject(DocQueryRegistry.symbol)
    queries: DocQueryRegistry,
    @Inject(DocRuntimeExtensionRegistry.symbol)
    extensions: DocRuntimeExtensionRegistry,
    @Inject(RenderContext.symbol)
    renderContext: RenderContext,
    @Inject(ScrollManager.symbol)
    scrollManager: ScrollManager,
    @Inject(Tree.symbol)
    sceneTree: Tree<PositionRect<HexColor>>,
    @Inject(DocEditorRuntimeConfigurationSymbol)
    configuration: DocEditorRuntimeConfiguration,
    @Inject(ConfigEngine.symbol)
    configEngine: ConfigEngine,
    @Inject(DocCursorManager.symbol)
    cursorManager: DocCursorManager,
    @Inject(DocLayoutEngine.symbol)
    layoutEngine: DocLayoutEngine,
    @Inject(DocVirtualLayoutStore.symbol)
    virtualLayouts: DocVirtualLayoutStore,
    @Inject(DocCommandBus.symbol)
    commands: DocCommandBus,
    @Inject(DocViewportEnvironment.symbol)
    viewportEnvironment: DocViewportEnvironment,
  ) {
    this.#queries = queries;
    this.#extensions = extensions;
    this.#renderContext = renderContext;
    this.#scrollManager = scrollManager;
    this.#sceneTree = sceneTree;
    this.#configuration = configuration;
    this.#configEngine = configEngine;
    this.#cursorManager = cursorManager;
    this.#layoutEngine = layoutEngine;
    this.#virtualLayouts = virtualLayouts;
    this.#commands = commands;
    this.#viewportEnvironment = viewportEnvironment;
    Object.freeze(this);
  }

  #assertCommandWrite(): void {
    if (!this.#commands.isExecuting())
      throw new SearError('Doc layout changes must run through editor.commands.run(...).');
  }

  /** Clears cached layout and page state. */
  public reset(): void {
    this.#assertCommandWrite();
    this.#virtualLayouts.reset();
    this.#latestVirtualLayoutSummary = null;
    this.#latestRenderLayout = null;
    this.#initialLoadMs = null;
    this.#renderedSummaryCount = 0;
    this.#lastCaretRevealKey = null;
  }

  public getLatestVirtualLayoutSummary(): DocVirtualLayoutSummary | null {
    return this.#latestVirtualLayoutSummary ?? this.#virtualLayouts.getLatestSummary();
  }

  public subscribeVirtualLayoutSummary(listener: DocVirtualLayoutSummaryListener): () => void {
    this.#virtualLayoutSummaryListeners.add(listener);
    const latestSummary = this.getLatestVirtualLayoutSummary();
    if (latestSummary) listener(latestSummary);
    const service = this;
    return function unsubscribeVirtualLayoutSummary(): void {
      service.#virtualLayoutSummaryListeners.delete(listener);
    };
  }

  public recordRenderPrepareTiming(mode: DocRenderPrepareMode, durationMs: number): void {
    this.#assertCommandWrite();
    const latestSummary = this.getLatestVirtualLayoutSummary();
    if (!latestSummary) return;
    const renderPhase = this.#renderedSummaryCount === 0 ? 'initial' : 'realtime';
    if (renderPhase === 'initial') this.#initialLoadMs = durationMs;
    this.#latestVirtualLayoutSummary = lockDocVirtualLayoutSummary({
      ...latestSummary,
      renderPhase,
      ...(this.#initialLoadMs === null ? {} : { initialLoadMs: this.#initialLoadMs }),
      timings: {
        ...latestSummary.timings,
        renderPrepareMode: mode,
        renderPrepareMs: durationMs,
      },
    });
    this.#renderedSummaryCount += 1;
    this.#publishVirtualLayoutSummary();
  }

  /** Records block-render reuse/debug stats for the latest render frame. */
  public recordBlockRenderDebugSnapshot(snapshot: DocBlockRenderDebugSnapshot): void {
    this.#assertCommandWrite();
    const latestSummary = this.getLatestVirtualLayoutSummary();
    if (!latestSummary) return;
    this.#latestVirtualLayoutSummary = lockDocVirtualLayoutSummary({
      ...latestSummary,
      blockRender: snapshot,
    });
    this.#publishVirtualLayoutSummary();
  }

  /** Builds the current render layout before plugins produce render nodes. */
  public prepareRenderLayout(
    contentRect: DocEditorContentRect,
    viewport: DocEditorViewport,
    renderOperations: DocRenderOperations = EMPTY_RENDER_OPERATIONS,
  ): DocRenderLayout {
    return this.#prepareLayout(contentRect, viewport, renderOperations);
  }

  #prepareLayout(
    contentRect: DocEditorContentRect,
    viewport: DocEditorViewport,
    renderOperations: DocRenderOperations,
    previous?: DocRenderLayout,
  ): DocRenderLayout {
    this.#assertCommandWrite();
    const doc = this.#queries.run(ReadDocCommittedStateQuery, undefined).document;
    const defaultConfig = this.#configEngine.getDefaultConfig();
    const reflowBlockIds = collectDocReflowBlockIds(renderOperations, doc);
    const repaintBlockIds = collectDocRepaintBlockIds(renderOperations, doc);
    const layoutInput = {
      contentRect,
      viewport,
      document: doc,
      selection: this.#queries.run(ReadDocSelectionQuery, undefined),
      verticalAlign: defaultConfig.docVerticalAlign,
      font: createDocFontDescriptor(defaultConfig),
      paragraphLayoutDefaults: {
        lineSpacing: { mode: 'multiple', value: defaultConfig.docLineHeightMultiplier },
        spacingAfter: defaultConfig.docParagraphSpacingAfter,
      } satisfies RichTextParagraphLayoutDefaults,
      cursorVisible: this.#extensions.get(DocViewRuntimeCapability.CaretState)?.isVisible() ?? true,
      reflowBlockIds,
      repaintBlockIds,
    };
    let layout = this.#virtualLayouts.prepare(layoutInput, previous);
    const previousScroll = this.#scrollManager.getState();
    this.#updateContentBoundary(
      Math.max(
        0,
        layout.documentRect.width - contentRect.width,
        layout.documentRect.x + layout.documentRect.width - viewport.width,
      ),
      Math.max(0, layout.documentRect.height - contentRect.height),
    );
    this.#viewportEnvironment.applyPendingZoomScroll();
    const clampedScroll = this.#scrollManager.getState();
    if (previousScroll.x !== clampedScroll.x || previousScroll.y !== clampedScroll.y) {
      layout = this.#virtualLayouts.prepare(layoutInput);
    }
    this.#updateSceneBoundary(
      layout.documentRect.x + layout.documentRect.width,
      layout.documentRect.y + layout.documentRect.height,
    );
    this.#latestVirtualLayoutSummary = this.#virtualLayouts.getLatestSummary();
    const blockLayoutDiff =
      previous && layout.pageMap === previous.pageMap
        ? DocBlockLayoutDiff.forViewport(previous.layoutCache, layout.layoutCache)
        : DocBlockLayoutDiff.compare(this.#latestRenderLayout?.layoutCache ?? null, layout.layoutCache, {
            reflowBlockIds: resolveFullReflowBlockIds(reflowBlockIds, layout.layoutCache),
            repaintBlockIds,
          });
    const result = Object.freeze({
      layoutCache: layout.layoutCache,
      blockLayoutDiff,
      pageMap: layout.pageMap,
      visibleBlocks: layout.visibleBlocks,
      documentRect: layout.documentRect,
      cursorX: layout.cursorX,
      cursorY: layout.cursorY,
      composingCaretPixelOffset: layout.composingCaretPixelOffset,
    });
    this.#latestRenderLayout = result;
    return result;
  }

  /** Reveals changed editing geometry; scroll-only frames never call this method. */
  public revealChangedCaret(contentRect: DocEditorContentRect, viewport: DocEditorViewport): boolean {
    this.#assertCommandWrite();
    const cursor = this.#cursorManager.getCursor();
    if (!cursor) return false;
    const key = JSON.stringify([
      this.#queries.run(ReadDocSelectionQuery, undefined),
      cursor.x,
      cursor.y,
      cursor.height,
    ]);
    if (key === this.#lastCaretRevealKey) return false;
    const initial = this.#lastCaretRevealKey === null;
    this.#lastCaretRevealKey = key;
    if (initial) return false;
    const scroll = this.#scrollManager.getState();
    const top = cursor.y - (cursor.ascent ?? cursor.height * 0.8);
    const bottom = cursor.y + (cursor.descent ?? cursor.height * 0.2);
    const bottomInset = Math.max(4, viewport.height - contentRect.y - contentRect.height);
    const rightInset = Math.max(4, viewport.width - contentRect.x - contentRect.width);
    const x =
      cursor.x < scroll.x + contentRect.x
        ? cursor.x - contentRect.x
        : cursor.x + 2 > scroll.x + viewport.width - rightInset
        ? cursor.x + 2 - viewport.width + rightInset
        : scroll.x;
    const y =
      top < scroll.y + contentRect.y
        ? top - contentRect.y
        : bottom > scroll.y + viewport.height - bottomInset
        ? bottom - viewport.height + bottomInset
        : scroll.y;
    this.#scrollManager.scrollTo(x, y);
    const next = this.#scrollManager.getState();
    return next.x !== scroll.x || next.y !== scroll.y;
  }

  /** Reuses the previous full-document layout and updates only viewport-derived fields. */
  public prepareViewportLayout(contentRect: DocEditorContentRect, viewport: DocEditorViewport): DocRenderLayout {
    return this.#prepareLayout(contentRect, viewport, EMPTY_RENDER_OPERATIONS, this.#latestRenderLayout ?? undefined);
  }

  /** Reuses the latest layout snapshot and refreshes selection/caret geometry only. */
  public refreshInteractionLayout(
    contentRect: DocEditorContentRect,
    _viewport: DocEditorViewport,
  ): DocRenderLayout | null {
    this.#assertCommandWrite();
    const latest = this.#latestRenderLayout;
    if (!latest || !isSameContentRect(latest.documentRect, contentRect)) return null;
    const selection = this.#queries.run(ReadDocSelectionQuery, undefined);
    const cursorRelative = this.#layoutEngine.cursorToPoint(selection.head, latest.layoutCache.snapshot);
    const composingCaretPixelOffset = this.#virtualLayouts.measureComposition(
      createDocFontDescriptor(this.#configEngine.getDefaultConfig()),
      selection.head,
    ).caretPixelOffset;
    this.#cursorManager.setCursor({
      x: latest.documentRect.x + cursorRelative.x,
      y: latest.documentRect.y + cursorRelative.y,
      height: cursorRelative.height,
      ascent: cursorRelative.ascent,
      descent: cursorRelative.descent,
      visible: this.#extensions.get(DocViewRuntimeCapability.CaretState)?.isVisible() ?? true,
    });
    this.#cursorManager.setSelectionRects(
      this.#layoutEngine.getSelectionRects(
        selection,
        latest.layoutCache.snapshot,
        latest.documentRect.x,
        latest.documentRect.y,
      ),
    );
    const result = Object.freeze({
      ...latest,
      cursorX: latest.documentRect.x + cursorRelative.x,
      cursorY: latest.documentRect.y + cursorRelative.y,
      composingCaretPixelOffset,
    });
    this.#latestRenderLayout = result;
    return result;
  }

  #updateContentBoundary(maxWidth: number, maxHeight: number): void {
    const next: readonly [number, number] = [maxWidth, maxHeight];
    if (this.#previousContentBoundary?.[0] === next[0] && this.#previousContentBoundary[1] === next[1]) return;
    this.#scrollManager.setContentBoundary(next[0], next[1]);
    this.#previousContentBoundary = next;
  }

  #publishVirtualLayoutSummary(): void {
    const latestSummary = this.getLatestVirtualLayoutSummary();
    if (!latestSummary) return;
    this.#virtualLayoutSummaryListeners.forEach(function notifyVirtualLayoutSummary(listener) {
      listener(latestSummary);
    });
  }

  #updateSceneBoundary(width: number, height: number): void {
    const next: readonly [number, number] = [Math.max(1, width), Math.max(1, height)];
    if (this.#previousSceneBoundary?.[0] === next[0] && this.#previousSceneBoundary[1] === next[1]) return;
    this.#sceneTree.updateBoundary(new PositionRect<HexColor>(0, 0, next[0], next[1]));
    this.#previousSceneBoundary = next;
  }
}

function resolveFullReflowBlockIds(
  reflowBlockIds: ReturnType<typeof collectDocReflowBlockIds>,
  layoutCache: DocLayoutCache,
): ReadonlySet<(typeof layoutCache.blocks)[number]['id']> {
  if (reflowBlockIds) return reflowBlockIds;
  return new Set(layoutCache.blocks.map((block) => block.id));
}

function isSameContentRect(
  documentRect: { readonly x: number; readonly y: number; readonly width: number },
  contentRect: DocEditorContentRect,
): boolean {
  return (
    documentRect.x === contentRect.x && documentRect.y === contentRect.y && documentRect.width === contentRect.width
  );
}
