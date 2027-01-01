import { isCollapsed, getPrimaryDocTextRange, docSelectionPointPath, resolveDocNodeId } from '@searsuite/sear-domain-doc';
import { measureDocSelectionRects } from './DocSelectionGeometry';
import { type DocVirtualLayoutResult } from './DocVirtualLayoutSupport';
import { DocCommandBus, DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { ConfigEngine } from '@searsuite/sear-assembly-config';
import {
  collectDocBlockSplice,
  collectDocReflowBlockIds,
  collectDocRepaintBlockIds,
  DocCursorManager,
  type DocRenderOperations,
} from '@searsuite/sear-assembly-core';
import { DocRuntimeExtensionRegistry } from '@searsuite/sear-assembly-doc';
import { ReadDocCommittedStateQuery, ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import { type RichTextParagraphLayoutDefaults } from '@searsuite/sear-domain-doc';
import { DocBlockLayoutDiff, DocLayoutEngine } from '@searsuite/sear-domain-editor';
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
import { DocBlockLayoutRegistry } from './DocBlockLayoutRegistry';
import { lockDocVirtualLayoutSummary } from './lockDocVirtualLayoutSummary';
import { readDocDraggedBlockIndexes } from './runtimePlugin/blockInteraction/DocBlockMovePreview';

export type DocVirtualLayoutSummaryListener = (summary: DocVirtualLayoutSummary) => void;
export type DocRenderPrepareMode = 'full' | 'viewport';
const EMPTY_RENDER_OPERATIONS: DocRenderOperations = [];

/** Layout/cache/page-map result exposed to document plugins for one render pass. */
export interface DocRenderLayout extends DocVirtualLayoutResult {
  readonly blockLayoutDiff: DocBlockLayoutDiff;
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
    @Inject(DocBlockLayoutRegistry.symbol) private readonly blockLayouts: DocBlockLayoutRegistry,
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
    const previewIndexes = this.blockLayouts.takePreviewChanges(doc);
    const committedReflowIds = collectDocReflowBlockIds(renderOperations, doc);
    const reflowBlockIds = committedReflowIds && previewIndexes.length
      ? new Set([...committedReflowIds, ...previewIndexes.flatMap((index) => doc[index] ? [resolveDocNodeId(doc[index], [index])] : [])])
      : committedReflowIds;
    const repaintBlockIds = collectDocRepaintBlockIds(renderOperations, doc);
    const zoomScroll = this.#viewportEnvironment.takePendingZoomScroll();
    const verticalAnchor = zoomScroll?.verticalAnchor
      ? this.#virtualLayouts.captureVerticalAnchor(doc, zoomScroll.verticalAnchor)
      : undefined;
    const layoutInput = {
      contentRect,
      viewport,
      ...(verticalAnchor ? { verticalAnchor } : {}),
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
      previewIndexes,
      retainedBlockIndexes: this.#queries.has(readDocDraggedBlockIndexes)
        ? this.#queries.run(readDocDraggedBlockIndexes, undefined)
        : undefined,
      splice: reflowBlockIds === null ? collectDocBlockSplice(renderOperations, doc.length) : null,
      editedIndexes:
        renderOperations?.map(({ ot }) => ot.p[0]).filter((index): index is number => typeof index === 'number') ?? [],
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
    if (zoomScroll) this.#scrollManager.scrollTo(zoomScroll.x, layout.anchoredScrollY ?? 0);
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
      previous && !previewIndexes.length && layout.pageMap === previous.pageMap
        ? DocBlockLayoutDiff.forViewport(previous.layoutCache, layout.layoutCache)
        : DocBlockLayoutDiff.compare(this.#latestRenderLayout?.layoutCache ?? null, layout.layoutCache, {
            ...(reflowBlockIds === null ? { fullReflow: true } : { reflowBlockIds }),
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
    // Preserve a reading anchor for a caret, but keep the active end of a replacement range visible.
    if (zoomScroll) {
      const range = getPrimaryDocTextRange(this.#queries.run(ReadDocSelectionQuery, undefined));
      if (range && !isCollapsed(range)) this.#lastCaretRevealKey = '';
      else this.revealChangedCaret(contentRect, viewport, false);
    }
    return result;
  }

  /** Reveals changed editing geometry; scroll-only frames never call this method. */
  public revealChangedCaret(contentRect: DocEditorContentRect, viewport: DocEditorViewport, reveal = true): boolean {
    this.#assertCommandWrite();
    if (this.blockLayouts.hasBlockPreviews()) return false;
    const cursor = this.#cursorManager.getCursor();
    if (!cursor) return false;
    const selection = this.#queries.run(ReadDocSelectionQuery, undefined);
    const textRange = getPrimaryDocTextRange(selection);
    if (!textRange) return false;
    const localViewport = this.#latestRenderLayout?.layoutCache.getBlockByIndex(textRange.head.path[0])?.horizontalViewport;
    const key = JSON.stringify([
      selection,
      cursor.x + (localViewport?.offsetX ?? 0),
      cursor.y,
      cursor.height,
    ]);
    if (key === this.#lastCaretRevealKey) return false;
    const initial = this.#lastCaretRevealKey === null;
    this.#lastCaretRevealKey = key;
    if (initial || !reveal) return false;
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
    if (!latest || !isSameContentRect(latest, contentRect)) return null;
    const selection = this.#queries.run(ReadDocSelectionQuery, undefined);
    const textRange = getPrimaryDocTextRange(selection);
    const focus = selection.primary?.head;
    const head = textRange?.head ?? { path: [focus ? docSelectionPointPath(focus)[0] ?? 0 : 0, 0], offset: 0 };
    if (textRange && this.#virtualLayouts.needsHorizontalReveal(head)) return null;
    const cursorRelative = this.#layoutEngine.cursorToPoint(head, latest.layoutCache.snapshot);
    const localViewport = latest.layoutCache.getBlockByIndex(head.path[0])?.horizontalViewport;
    const composingCaretPixelOffset = this.#virtualLayouts.measureComposition(
      createDocFontDescriptor(this.#configEngine.getDefaultConfig()),
      head,
    ).caretPixelOffset;
    this.#cursorManager.setCursor({
      x: latest.documentRect.x + cursorRelative.x,
      y: latest.documentRect.y + cursorRelative.y,
      height: cursorRelative.height,
      ascent: cursorRelative.ascent,
      descent: cursorRelative.descent,
      visible: !!textRange && !this.blockLayouts.hasBlockPreviews() && (this.#extensions.get(DocViewRuntimeCapability.CaretState)?.isVisible() ?? true) &&
        (!localViewport || (cursorRelative.x >= 0 && cursorRelative.x <= localViewport.width)),
    });
    this.#cursorManager.setSelectionRects(
      measureDocSelectionRects(
        selection, this.#layoutEngine,
        latest.layoutCache.snapshot, latest.visibleBlocks,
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

function isSameContentRect(layout: DocRenderLayout, contentRect: DocEditorContentRect): boolean {
  return (
    layout.documentRect.x === contentRect.x &&
    layout.documentRect.y === contentRect.y &&
    layout.layoutCache.blockIndex?.width === contentRect.width
  );
}
