import { getPrimaryDocTextRange, docSelectionPointPath } from '@searsuite/sear-domain-doc';
import { measureDocSelectionRects } from './DocSelectionGeometry';
import { DocCommandBus } from '@searsuite/sear-assembly-commands';
import { DocCompositionManager, DocCursorManager, type DocCompositionProvider } from '@searsuite/sear-assembly-core';
import { UpdateDocNavigationSnapshotCommand } from '@searsuite/sear-assembly-doc';
import {
  RichTextBlockFlowRegistry,
  RichTextInlineStyleRegistry,
  defaultRichTextParagraphLayoutDefaults,
  isTextNode,
  resolveDocNodeId,
  type LayoutLine,
  type RichDocNode,
  type RichTextParagraphLayoutDefaults,
} from '@searsuite/sear-domain-doc';
import {
  DocBlockIndex,
  type DocBlockMetrics,
  DocLayoutCache,
  DocLayoutEngine,
  DocPageMap,
} from '@searsuite/sear-domain-editor';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform } from '@searsuite/sear-foundation-platform';
import { TextMeasurementManager } from '@searsuite/sear-render-metrics';
import { RichTextRunRenderRegistry, resolveRichTextInsertionFont } from '@searsuite/sear-render-node';
import { ScrollManager } from '@searsuite/sear-render-scroll';
import {
  compareNumericIndex,
  formatMaterializedIndexes,
  type DocCursorPos,
  type DocEditorViewport,
  type DocVerticalBlockAnchor,
  type DocVerticalViewportAnchor,
  type DocVirtualLayoutInput,
  type DocVirtualLayoutResult,
  type DocVirtualLayoutSummary,
} from './DocVirtualLayoutSupport';
import { lockDocVirtualLayoutSummary } from './lockDocVirtualLayoutSummary';
import { DocBlockLayoutRegistry } from './DocBlockLayoutRegistry';
import { DocTextLayoutMeasurer } from './DocTextLayoutMeasurer';

export type {
  DocBlockRenderDebugCopy,
  DocBlockRenderDebugRect,
  DocBlockRenderDebugSnapshot,
} from '@searsuite/sear-domain-editor';
export type {
  DocVirtualLayoutInput,
  DocVirtualLayoutRenderPhase,
  DocVirtualLayoutResult,
  DocVirtualLayoutSummary,
  DocVirtualLayoutTimingSummary,
} from './DocVirtualLayoutSupport';

/** Maintains estimated block geometry and lazily materializes visible rich-text lines. */
@Injectable()
export class DocVirtualLayoutStore {
  readonly #layoutEngine: DocLayoutEngine;
  readonly #measurements: TextMeasurementManager;
  readonly #inlineStyleRegistry: RichTextInlineStyleRegistry;
  readonly #blockFlowRegistry: RichTextBlockFlowRegistry;
  readonly #runRenderRegistry: RichTextRunRenderRegistry;
  readonly #cursorManager: DocCursorManager;
  readonly #compositionProvider: DocCompositionProvider;
  readonly #scrollManager: ScrollManager;
  readonly #platform: Platform;
  readonly #commands: DocCommandBus;

  public static readonly symbol = Symbol.for('DocVirtualLayoutStore');

  #document: readonly RichDocNode[] | null = null;
  #index = DocBlockIndex.from([], 0);
  #font: string | undefined;
  #paragraphLayoutDefaults: RichTextParagraphLayoutDefaults = defaultRichTextParagraphLayoutDefaults;
  #latestSummary: DocVirtualLayoutSummary | null = null;
  readonly #horizontalOffsets = new Map<string, number>();
  #lastViewportHead: string | undefined;

  public constructor(
    @Inject(DocLayoutEngine.symbol)
    layoutEngine: DocLayoutEngine,
    @Inject(TextMeasurementManager.symbol)
    measurements: TextMeasurementManager,
    @Inject(RichTextInlineStyleRegistry.symbol)
    inlineStyleRegistry: RichTextInlineStyleRegistry,
    @Inject(RichTextBlockFlowRegistry.symbol)
    blockFlowRegistry: RichTextBlockFlowRegistry,
    @Inject(RichTextRunRenderRegistry.symbol)
    runRenderRegistry: RichTextRunRenderRegistry,
    @Inject(DocCursorManager.symbol)
    cursorManager: DocCursorManager,
    @Inject(DocCompositionManager.symbol)
    compositionProvider: DocCompositionProvider,
    @Inject(ScrollManager.symbol)
    scrollManager: ScrollManager,
    @Inject(Platform.symbol)
    platform: Platform,
    @Inject(DocCommandBus.symbol)
    commands: DocCommandBus,
    @Inject(DocBlockLayoutRegistry.symbol)
    private readonly blockLayouts: DocBlockLayoutRegistry,
    @Inject(DocTextLayoutMeasurer.symbol)
    private readonly textLayouts: DocTextLayoutMeasurer,
  ) {
    this.#layoutEngine = layoutEngine;
    this.#measurements = measurements;
    this.#inlineStyleRegistry = inlineStyleRegistry;
    this.#blockFlowRegistry = blockFlowRegistry;
    this.#runRenderRegistry = runRenderRegistry;
    this.#cursorManager = cursorManager;
    this.#compositionProvider = compositionProvider;
    this.#scrollManager = scrollManager;
    this.#platform = platform;
    this.#commands = commands;
    Object.freeze(this);
  }

  #assertCommandWrite(): void {
    if (!this.#commands.isExecuting())
      throw new SearError('Doc layout changes must run through editor.commands.run(...).');
  }

  public reset(): void {
    this.#assertCommandWrite();
    this.#document = null;
    this.#index = DocBlockIndex.from([], 0);
    this.#font = undefined;
    this.#latestSummary = null;
    this.#horizontalOffsets.clear();
    this.#lastViewportHead = undefined;
    this.#paragraphLayoutDefaults = defaultRichTextParagraphLayoutDefaults;
  }

  public getLatestSummary(): DocVirtualLayoutSummary | null {
    return this.#latestSummary;
  }

  /** Scrolls one measured compound block without repeating text measurement. */
  public scrollBlockHorizontally(rank: number, id: string, offsetX: number): boolean {
    this.#assertCommandWrite();
    const block = this.#index.getByIndex(rank);
    const value = this.#index.metrics(rank);
    const viewport = value?.measurement?.horizontalViewport;
    if (!block || block.id !== id || !value || !viewport) return false;
    const offset = Math.min(viewport.contentWidth - viewport.width, Math.max(0, offsetX));
    if (!Number.isFinite(offset) || offset === viewport.offsetX) return false;
    if (offset) this.#horizontalOffsets.set(id, offset);
    else this.#horizontalOffsets.delete(id);
    this.#index = this.#index.set(rank, this.#withHorizontalOffset(value, offset));
    return true;
  }

  /** Reports when a changed caret requires a local block viewport frame. */
  public needsHorizontalReveal(position: DocCursorPos): boolean {
    const value = this.#index.metrics(position.path[0]);
    if (!value?.measurement?.horizontalViewport) {
      this.#lastViewportHead = undefined;
      return false;
    }
    const key = JSON.stringify(position);
    if (key === this.#lastViewportHead) return false;
    const offset = this.#revealOffset(value, position);
    if (offset !== undefined && offset !== value?.measurement?.horizontalViewport?.offsetX) return true;
    this.#lastViewportHead = key;
    return false;
  }

  #withHorizontalOffset(value: DocBlockMetrics, offsetX: number): DocBlockMetrics {
    const measurement = value.measurement!;
    const viewport = measurement.horizontalViewport!;
    return { ...value, measurement: { ...measurement, horizontalViewport: { ...viewport, offsetX } } };
  }

  #revealOffset(value: DocBlockMetrics, position: DocCursorPos): number | undefined {
    const measurement = value.measurement;
    const viewport = measurement?.horizontalViewport;
    if (!measurement || !viewport) return undefined;
    const caret = this.#layoutEngine.cursorToPoint(position, { lines: [...measurement.lines] });
    const inset = Math.min(8, viewport.width / 2);
    const offset = Math.min(viewport.contentWidth - viewport.width, Math.max(0,
      Math.min(caret.x - inset, Math.max(viewport.offsetX, caret.x + inset - viewport.width))));
    return offset;
  }

  /** Measures the IME overlay with the insertion run's resolved typography. */
  public measureComposition(font: string, position: DocCursorPos) {
    return this.#compositionProvider.measure(
      resolveRichTextInsertionFont({
        font,
        document: this.#document ?? [],
        position,
        inlineStyles: this.#inlineStyleRegistry,
        runRenderers: this.#runRenderRegistry,
      }),
    );
  }

  /** Captures the reading block before reflow changes its geometry. */
  public captureVerticalAnchor(
    document: readonly RichDocNode[],
    point: DocVerticalViewportAnchor,
  ): DocVerticalBlockAnchor | undefined {
    if (this.#document !== document) return undefined;
    const block = this.#index.getByIndex(this.#index.findIndexAt(point.documentY));
    if (!block) return undefined;
    return {
      index: block.index,
      fraction: Math.max(0, Math.min(1, (point.documentY - block.rect.y) / Math.max(1, block.flowHeight))),
      viewportY: point.viewportY,
    };
  }

  public prepare(input: DocVirtualLayoutInput, previous?: DocVirtualLayoutResult): DocVirtualLayoutResult {
    this.#assertCommandWrite();
    const totalStart = this.#platform.now();
    const contentWidth = Math.max(0, input.contentRect.width);

    const documentModelStart = this.#platform.now();
    const defaults = input.paragraphLayoutDefaults ?? defaultRichTextParagraphLayoutDefaults;
    const sameGeometry =
      this.#index.width === contentWidth &&
      this.#font === input.font &&
      sameParagraphLayoutDefaults(this.#paragraphLayoutDefaults, defaults);
    if (this.#document && this.#document !== input.document && (!input.editedIndexes?.length || input.reflowBlockIds === null)) {
      this.#horizontalOffsets.clear();
      this.#lastViewportHead = undefined;
    }
    const reused = sameGeometry && this.#document === input.document;
    const defaultHeight = Math.max(1, this.#measurements.measureSpace(input.font ?? '16px sans-serif').height);
    const anchor = input.verticalAnchor;
    let index = this.#prepareIndex(input, contentWidth, defaultHeight, sameGeometry);
    for (const rank of input.previewIndexes ?? []) {
      const value = index.metrics(rank);
      if (value?.measurement) {
        const { measurement: _measurement, ...estimate } = value;
        index = index.set(rank, estimate);
      }
    }
    const documentModelMs = this.#readElapsed(documentModelStart);

    const viewportRangeStart = this.#platform.now();
    const visibleRange = this.#computeMaterializationRange(input.viewport, index, defaultHeight, anchor?.index);
    const textRange = getPrimaryDocTextRange(input.selection);
    const primary = input.selection.primary?.head;
    const cursor = primary ? docSelectionPointPath(primary)[0] ?? -1 : -1;
    const head = textRange?.head ?? { path: [Math.max(0, cursor), 0], offset: 0 };
    const cursorBlockIndex = Number.isInteger(cursor) && cursor >= 0 && cursor < index.length ? cursor : null;
    const materializedIndexes = this.#createMaterializedIndexes(visibleRange, cursorBlockIndex, input);
    const viewportRangeMs = this.#readElapsed(viewportRangeStart);

    const materializeBlocksStart = this.#platform.now();
    const updates = new Map<number, DocBlockMetrics>();
    let heightChanged = false;
    for (const rank of materializedIndexes) {
      const value = index.metrics(rank)!;
      const node = input.document[rank];
      const spacing = this.#blockFlowRegistry.resolve({ node, index: rank, blockCount: index.length });
      const measurement = value.measurement;
      if (measurement && (measurement.relativePaths || measurement.index === rank) && measurement.spacing === spacing)
        continue;
      let next = this.#measureBlock(node, rank, input, spacing);
      const horizontal = next.measurement?.horizontalViewport;
      if (horizontal) {
        const id = resolveDocNodeId(node, [rank]);
        const offset = Math.min(horizontal.contentWidth - horizontal.width, this.#horizontalOffsets.get(id) ?? 0);
        next = this.#withHorizontalOffset(next, offset);
        if (this.blockLayouts.projectBlock(node, rank) === node) {
          if (offset) this.#horizontalOffsets.set(id, offset);
          else this.#horizontalOffsets.delete(id);
        }
      }
      if (value.flowHeight !== next.flowHeight) heightChanged = true;
      updates.set(rank, next);
    }
    const materializeBlocksMs = this.#readElapsed(materializeBlocksStart);
    const heightCorrectionStart = this.#platform.now();
    for (const [rank, value] of updates) index = index.set(rank, value);
    const cursorMetrics = cursorBlockIndex === null ? undefined : index.metrics(cursorBlockIndex);
    if (!this.blockLayouts.hasBlockPreviews() && textRange && cursorBlockIndex !== null && cursorMetrics?.measurement?.horizontalViewport) {
      const headKey = JSON.stringify(head);
      if (headKey !== this.#lastViewportHead || !sameGeometry) {
        const offset = this.#revealOffset(cursorMetrics, head);
        if (offset !== undefined && offset !== cursorMetrics.measurement.horizontalViewport.offsetX) {
          const id = index.getByIndex(cursorBlockIndex)!.id;
          if (offset) this.#horizontalOffsets.set(id, offset);
          else this.#horizontalOffsets.delete(id);
          index = index.set(cursorBlockIndex, this.#withHorizontalOffset(cursorMetrics, offset));
        }
      }
      this.#lastViewportHead = headKey;
    } else this.#lastViewportHead = undefined;
    const heightCorrectionMs = this.#readElapsed(heightCorrectionStart);

    const snapshotCacheStart = this.#platform.now();
    const pageHeight = Math.max(1, input.contentRect.height);
    const sameIndex = previous?.layoutCache.blockIndex === index;
    const sameWindow =
      sameIndex &&
      previous.visibleBlocks.length === materializedIndexes.length &&
      previous.visibleBlocks.every((block, i) => block.index === materializedIndexes[i]);
    const cache = sameWindow ? previous.layoutCache : this.#createCache(index, materializedIndexes);
    const pageMap =
      sameIndex && previous.pageMap.pageHeight === pageHeight
        ? previous.pageMap
        : DocPageMap.fromLayoutCache(cache, pageHeight);
    const visibleBlocks = sameWindow
      ? previous.visibleBlocks
      : materializedIndexes.map((rank) => cache.getBlockByIndex(rank)!);
    const snapshot = cache.snapshot;
    const snapshotCacheMs = this.#readElapsed(snapshotCacheStart);
    const documentRect = {
      x: input.contentRect.x,
      y: input.contentRect.y,
      width: index.contentWidth,
      height: Math.max(1, index.height),
    };
    const nextAnchor = anchor ? index.getByIndex(anchor.index) : null;
    const anchoredScrollY =
      nextAnchor && anchor
        ? nextAnchor.rect.y + nextAnchor.flowHeight * anchor.fraction - anchor.viewportY
        : undefined;

    // Publish only after the complete candidate geometry and navigation window have been built.
    this.#index = index;
    this.#document = input.document;
    this.#paragraphLayoutDefaults = defaults;
    this.#font = input.font;
    const cursorRelative = this.#layoutEngine.cursorToPoint(head, snapshot);
    const composingCaretPixelOffset = this.measureComposition(
      input.font ?? '16px sans-serif',
      head,
    ).caretPixelOffset;

    const cursorSelectionStart = this.#platform.now();
    if (!this.blockLayouts.hasBlockPreviews() && this.#commands.has(UpdateDocNavigationSnapshotCommand))
      this.#commands.run(UpdateDocNavigationSnapshotCommand, snapshot);
    const viewport = cursorBlockIndex === null ? undefined : index.metrics(cursorBlockIndex)?.measurement?.horizontalViewport;
    this.#cursorManager.setCursor({
      x: documentRect.x + cursorRelative.x,
      y: documentRect.y + cursorRelative.y,
      height: cursorRelative.height,
      ascent: cursorRelative.ascent,
      descent: cursorRelative.descent,
      visible: !!textRange && input.cursorVisible && !this.blockLayouts.hasBlockPreviews() && (!viewport || (cursorRelative.x >= 0 && cursorRelative.x <= viewport.width)),
    });
    this.#cursorManager.setSelectionRects(
      measureDocSelectionRects(input.selection, this.#layoutEngine, snapshot, visibleBlocks, documentRect.x, documentRect.y),
    );
    const cursorSelectionMs = this.#readElapsed(cursorSelectionStart);
    const virtualLayoutTotalMs = this.#readElapsed(totalStart);
    this.#latestSummary = lockDocVirtualLayoutSummary({
      model: reused ? 'reused' : 'rebuilt',
      totalBlocks: index.length,
      rangeStart: visibleRange.start,
      rangeEnd: visibleRange.end,
      cursorBlock: cursorBlockIndex,
      materializedBlocks: materializedIndexes.length,
      materializedIndexes: formatMaterializedIndexes(materializedIndexes),
      cacheHits: materializedIndexes.length - updates.size,
      cacheMisses: updates.size,
      heightIndexUpdated: heightChanged,
      documentHeight: documentRect.height,
      timings: {
        documentModelMs,
        viewportRangeMs,
        materializeBlocksMs,
        heightCorrectionMs,
        snapshotCacheMs,
        cursorSelectionMs,
        virtualLayoutTotalMs,
      },
    });

    return Object.freeze({
      layoutCache: cache,
      pageMap,
      visibleBlocks: Object.freeze(visibleBlocks),
      documentRect: Object.freeze(documentRect),
      cursorX: documentRect.x + cursorRelative.x,
      cursorY: documentRect.y + cursorRelative.y,
      composingCaretPixelOffset,
      ...(anchoredScrollY === undefined ? {} : { anchoredScrollY }),
    });
  }

  #prepareIndex(
    input: DocVirtualLayoutInput,
    width: number,
    defaultHeight: number,
    sameGeometry: boolean,
  ): DocBlockIndex {
    const document = input.document;
    const previous = this.#document;
    const estimate = (node: RichDocNode, index: number): DocBlockMetrics => {
      const height = defaultHeight + this.#blockFlowRegistry.resolve({ node, index, blockCount: document.length });
      return { ...blockIdentity(node, index), height, flowHeight: height };
    };
    if (!previous || !sameGeometry || (previous !== document && !input.editedIndexes?.length)) {
      return DocBlockIndex.from(document.map(estimate), width);
    }
    let tree = this.#index;
    if (previous !== document && (input.reflowBlockIds === null || previous.length !== document.length)) {
      const splice = input.splice;
      if (!splice || splice.previousCount !== previous.length) return DocBlockIndex.from(document.map(estimate), width);
      const { start: first, oldEnd, newEnd } = splice;
      if (oldEnd - first + newEnd - first > document.length) return DocBlockIndex.from(document.map(estimate), width);
      for (let rank = oldEnd - 1; rank >= first; rank--) tree = tree.remove(rank);
      for (let rank = first; rank < newEnd; rank++) tree = tree.insert(rank, estimate(document[rank], rank));
      return tree;
    }
    if (input.reflowBlockIds === null) return DocBlockIndex.from(document.map(estimate), width);
    for (const rank of new Set(input.editedIndexes)) {
      const node = document[rank];
      const old = tree.metrics(rank);
      if (!old || !node) continue;
      const id = resolveDocNodeId(node, [rank]);
      if (old.measurement?.canRefreshPaint && input.repaintBlockIds?.has(id) && !input.reflowBlockIds?.has(id)) {
        const lines = this.#refreshPaint(node, old.measurement.lines);
        tree = tree.set(rank, { ...old, measurement: { ...old.measurement, lines } });
      } else {
        tree = tree.set(rank, {
          ...blockIdentity(node, rank),
          height: old.height,
          flowHeight: old.flowHeight,
          ...(old.width === undefined ? {} : { width: old.width }),
        });
      }
    }
    return tree;
  }

  #computeMaterializationRange(
    viewport: DocEditorViewport,
    index: DocBlockIndex,
    defaultHeight: number,
    anchorIndex?: number,
  ) {
    if (index.length === 0) return { start: 0, end: -1 };
    const overscan = Math.max(1, Math.ceil(viewport.height / defaultHeight));
    const count = overscan * 3;
    const anchor = anchorIndex ?? index.findIndexAt(this.#scrollManager.getState().y);
    const start = Math.min(Math.max(0, anchor - overscan), Math.max(0, index.length - count));
    return { start, end: Math.min(index.length - 1, start + count - 1) };
  }

  #createMaterializedIndexes(
    range: { readonly start: number; readonly end: number },
    cursorBlockIndex: number | null,
    input: Pick<DocVirtualLayoutInput, 'previewIndexes' | 'retainedBlockIndexes' | 'document'>,
  ): readonly number[] {
    const indexes = new Set((input.previewIndexes ?? []).filter((rank) => rank >= 0 && rank < input.document.length));
    for (let index = range.start; index <= range.end; index++) indexes.add(index);
    if (cursorBlockIndex !== null) indexes.add(cursorBlockIndex);
    for (const retained of input.retainedBlockIndexes ?? [])
      if (retained >= 0 && retained < input.document.length) indexes.add(retained);
    return [...indexes].sort(compareNumericIndex);
  }

  #measureBlock(node: RichDocNode, index: number, input: DocVirtualLayoutInput, spacing: number): DocBlockMetrics {
    const measured = this.blockLayouts.layout({
      node: this.blockLayouts.projectBlock(node, index),
      path: [index],
      width: Math.max(0, input.contentRect.width),
      paragraphDefaults: input.paragraphLayoutDefaults ?? defaultRichTextParagraphLayoutDefaults,
      ...this.textLayouts.createSession(
        input.font,
        input.paragraphLayoutDefaults ?? defaultRichTextParagraphLayoutDefaults,
      ),
      flowSpacing: spacing,
    });
    const height = Math.max(1, measured.height);
    return {
      ...blockIdentity(node, index),
      height,
      ...(measured.width === undefined ? {} : { width: measured.width }),
      flowHeight: Math.max(1, measured.flowHeight ?? height),
      measurement: {
        index,
        spacing,
        ...(measured.relativePaths && !measured.boxes
          ? {
              relativePaths: true,
              lines: measured.lines.map((line) => ({ ...line, textNodePath: line.textNodePath.slice(1) })),
            }
          : { lines: measured.lines }),
        ...(measured.boxes ? { boxes: measured.boxes } : {}),
        ...(measured.horizontalViewport ? { horizontalViewport: measured.horizontalViewport } : {}),
        ...(measured.handles ? { handles: measured.handles } : {}),
        ...(measured.viewGeometry ? { viewGeometry: measured.viewGeometry } : {}),
        ...(measured.canRefreshPaint === undefined ? {} : { canRefreshPaint: measured.canRefreshPaint }),
      },
    };
  }

  #refreshPaint(node: RichDocNode, lines: readonly LayoutLine[]): LayoutLine[] {
    const defaults = this.textLayouts.blockDefaults(node);
    return lines.map((line) => ({
      ...line,
      chars: line.chars.map((char) => {
        if (char.textNodeIndex === void 0) return char;
        const child = (node.content as RichDocNode[])[char.textNodeIndex];
        if (!isTextNode(child)) return char;
        const style = this.#inlineStyleRegistry.readTextNodeStyle(child, defaults);
        if (style) return { ...char, style };
        const { style: _removedStyle, ...rest } = char;
        return rest;
      }),
    }));
  }

  #createCache(index: DocBlockIndex, ranks: readonly number[]): DocLayoutCache {
    const lines: LayoutLine[] = [];
    for (const rank of ranks) {
      const top = index.getByIndex(rank)!.rect.y;
      const measurement = index.metrics(rank)!.measurement!;
      for (const line of measurement.lines) {
        const textNodePath = measurement.relativePaths ? [rank, ...line.textNodePath] : line.textNodePath;
        lines.push({ ...line, textNodePath, x: line.x - (measurement.horizontalViewport?.offsetX ?? 0), y: top + line.y });
      }
    }
    return new DocLayoutCache({ lines }, index);
  }

  #readElapsed(start: number): number {
    return this.#platform.now() - start;
  }
}

function blockIdentity(node: RichDocNode, index: number): Pick<DocBlockMetrics, 'id'> {
  return node.id?.trim() ? { id: resolveDocNodeId(node, [index]) } : {};
}

function sameParagraphLayoutDefaults(
  left: RichTextParagraphLayoutDefaults,
  right: RichTextParagraphLayoutDefaults,
): boolean {
  return (
    left.spacingAfter === right.spacingAfter &&
    left.lineSpacing.mode === right.lineSpacing.mode &&
    left.lineSpacing.value === right.lineSpacing.value
  );
}
