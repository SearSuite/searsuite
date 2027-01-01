import {
  DocCompositionManager,
  DocCursorManager,
  DocEditorLayout,
  NoopDocCompositionProvider,
  type DocCompositionProvider,
  type DocPreparedEditorRenderLayout,
} from '@searsuite/sear-assembly-core';
import {
  createDocEditNodeRegistry,
  createDocEditStyleRegistry,
  SheetClipboardPlugin,
  SheetEmbeddedEditorPluginRegistry,
  SheetFormulaReferencePlugin,
  type SheetEmbeddedEditorPluginContext,
} from '@searsuite/sear-assembly-doc';
import {
  createDefaultRichTextLineBoxContribution,
  RichTextBlockFlowRegistry,
  RichTextInlineStyleRegistry,
  RichTextLineBoxRegistry,
  type DocTextRange,
  type RichTextInlineStyle,
} from '@searsuite/sear-domain-doc';
import { DocLayoutEngine } from '@searsuite/sear-domain-editor';
import { SearError } from '@searsuite/sear-foundation-error';
import { PositionRect } from '@searsuite/sear-foundation-rect';
import { RenderContext } from '@searsuite/sear-render-context';
import { createFontDescriptor, createHostTextShaper } from '@searsuite/sear-render-metrics';
import {
  BlockManager,
  createBuiltinRichTextRunRenderContributions,
  RichTextCaretNode,
  RichTextCompositionNode,
  RichTextContentNode,
  RichTextLineRenderer,
  RichTextRunRenderer,
  RichTextRunRenderRegistry,
  RichTextSelectionNode,
  resolveRichTextInsertionFont,
} from '@searsuite/sear-render-node';
import type { SheetDocument, SheetEditorRect, SheetEmbeddedEditorContext } from '@searsuite/sear-sheet-editor-contract';
import { cloneSheetDocument, lockSheetDocumentSnapshot } from './DocumentSnapshotBoundary';
import { defaultEmbeddedDocConfig } from './embeddedDocConfig';
import { SheetCellContextView } from './embeddedView/cellContext/SheetCellContextView';
import { SheetOverflowView } from './embeddedView/overflow/SheetOverflowView';
import { type SheetEmbeddedEditorViewContext } from './embeddedView/SheetEmbeddedEditorView';
import { SheetEmbeddedEditorViewRegistry } from './embeddedView/SheetEmbeddedEditorViewRegistry';
import { lockSheetEmbeddedEditorContext } from './lockSheetEmbeddedEditorContext';
import type { SearCoreEditorAdapterOptions } from './SearCoreEditorAdapterOptions';

/** Presentation-only Doc layout and drawing resources owned by one Sheet adapter. */
export class SearCoreEditorRuntime {
  public readonly layout: DocEditorLayout;
  public readonly cursor: DocCursorManager;
  public readonly composition: DocCompositionManager;
  public readonly inlineStyles: RichTextInlineStyleRegistry;
  public readonly runRenderRegistry: RichTextRunRenderRegistry;
  readonly #lineRenderer: RichTextLineRenderer;
  public readonly lineBoxes: RichTextLineBoxRegistry;
  public readonly fontSize: number;
  public readonly fontFamily: string;
  public readonly fontDescriptor: string;
  public readonly padding: number;
  public readonly sheetPlugins: SheetEmbeddedEditorPluginRegistry;
  public readonly sheetViews: SheetEmbeddedEditorViewRegistry;

  readonly #measurementContext: RenderContext;
  #destroyed = false;
  #isCommandExecuting: (() => boolean) | null = null;
  readonly #teardownToken = {};
  #ownerToken: object | null = null;
  #readEditComposition: (() => { readonly text: string; readonly caretOffset: number }) | undefined;
  readonly #noComposition = new NoopDocCompositionProvider();

  public constructor(context: SheetEmbeddedEditorContext, options: SearCoreEditorAdapterOptions) {
    lockSheetEmbeddedEditorContext(context);
    this.#measurementContext = context.renderContext;
    const textShaper = createHostTextShaper(options, context.renderContext);
    this.fontSize = options.embeddedDocConfig?.fontSize ?? defaultEmbeddedDocConfig.fontSize;
    this.fontFamily = options.embeddedDocConfig?.fontFamily ?? defaultEmbeddedDocConfig.fontFamily;
    this.fontDescriptor = createFontDescriptor({ fontSize: this.fontSize, fontFamily: this.fontFamily });
    this.padding = options.embeddedDocConfig?.padding ?? defaultEmbeddedDocConfig.padding;
    this.sheetPlugins = new SheetEmbeddedEditorPluginRegistry();
    const plugins = options.plugins ?? [new SheetClipboardPlugin(), new SheetFormulaReferencePlugin()];
    plugins.forEach((plugin) => this.sheetPlugins.register(typeof plugin === 'function' ? new plugin() : plugin));
    const initialDocument = lockSheetDocumentSnapshot(cloneSheetDocument(context.documentAccessor.read()));
    this.sheetPlugins.initialize(this.pluginContext(initialDocument));
    this.sheetViews = new SheetEmbeddedEditorViewRegistry();
    const views = options.viewExtensions ?? [new SheetCellContextView(), new SheetOverflowView()];
    try {
      views.forEach((view) => this.sheetViews.register(typeof view === 'function' ? new view() : view));
      this.sheetViews.initialize(this.viewContext(context, initialDocument));
    } catch (error) {
      this.sheetViews.dispose();
      this.sheetPlugins.dispose();
      throw error;
    }

    this.inlineStyles = createDocEditStyleRegistry(options.inlineStyleContributions?.());
    this.runRenderRegistry = new RichTextRunRenderRegistry();
    const runRenderers = options.inlineStyleRenderers ?? createBuiltinRichTextRunRenderContributions();
    runRenderers.forEach((contribution) => this.runRenderRegistry.register(contribution));
    const runRenderer = new RichTextRunRenderer(this.runRenderRegistry);
    this.#lineRenderer = new RichTextLineRenderer(this.inlineStyles, runRenderer);
    this.lineBoxes = new RichTextLineBoxRegistry();
    this.lineBoxes.register(createDefaultRichTextLineBoxContribution());
    const nodes = createDocEditNodeRegistry();
    const blockManager = new BlockManager(
      textShaper,
      this.inlineStyles,
      this.runRenderRegistry,
      this.lineBoxes,
      this.fontDescriptor,
      undefined,
      nodes,
    );
    this.cursor = new DocCursorManager();
    this.composition = new DocCompositionManager(textShaper);
    this.composition.bindReader(() => this.#readEditComposition?.() ?? { text: '', caretOffset: 0 });
    const layout = new DocLayoutEngine(new RichTextBlockFlowRegistry(0, nodes));
    this.layout = new DocEditorLayout(blockManager, this.cursor, this.composition, layout, nodes);
    this.layout.enforceTeardownBoundary(this.#teardownToken);
    if (context.isCommandExecuting) this.enforceCommandBoundary(context.isCommandExecuting);
  }

  /** Binds embedded plugin and document writes to the owning Sheet command bus. */
  public enforceCommandBoundary(isCommandExecuting: () => boolean): void {
    if (this.#isCommandExecuting) throw new SearError('Sheet embedded runtime command boundary is already installed.');
    this.#isCommandExecuting = isCommandExecuting;
    DocEditorLayout.prototype.enforceCommandBoundary.call(this.layout, isCommandExecuting);
    BlockManager.prototype.enforceCommandBoundary.call(this.layout.blockManager, isCommandExecuting);
    DocCursorManager.prototype.enforceCommandBoundary.call(this.cursor, isCommandExecuting, this.#teardownToken);
    DocCompositionManager.prototype.enforceCommandBoundary.call(
      this.composition,
      isCommandExecuting,
      this.#teardownToken,
    );
    const assertWrite = (): void => {
      if (!isCommandExecuting())
        throw new SearError('Sheet embedded extensions must change through editor.commands.run(...).');
    };
    SheetEmbeddedEditorPluginRegistry.prototype.enforceWriteBoundary.call(
      this.sheetPlugins,
      assertWrite,
      this.#teardownToken,
    );
    SheetEmbeddedEditorViewRegistry.prototype.enforceWriteBoundary.call(
      this.sheetViews,
      assertWrite,
      this.#teardownToken,
    );
    RichTextInlineStyleRegistry.prototype.enforceWriteBoundary.call(this.inlineStyles, assertWrite);
    RichTextRunRenderRegistry.prototype.enforceWriteBoundary.call(this.runRenderRegistry, assertWrite);
    RichTextLineBoxRegistry.prototype.enforceWriteBoundary.call(this.lineBoxes, assertWrite);
  }

  /** Binds the active semantic edit model's composition reader for its lifetime. */
  public bindEditComposition(read: () => { readonly text: string; readonly caretOffset: number }): () => void {
    this.#assertLive();
    if (this.#isCommandExecuting && !this.#isCommandExecuting())
      throw new SearError('Sheet edit composition must be bound through editor.commands.run(...).');
    this.#readEditComposition = read;
    return () => {
      if (this.#readEditComposition === read) this.#readEditComposition = undefined;
    };
  }

  public bindTeardownToken(token: object): void {
    if (this.#ownerToken) throw new SearError('Sheet embedded runtime teardown is already bound.');
    this.#ownerToken = token;
  }

  #measureBlocks(document: SheetDocument, font: string) {
    this.#assertLive();
    const blocks = this.layout.blockManager.createDetached();
    blocks.setBaseFont(font);
    for (const node of this.layout.materializeSnapshot(document)) blocks.add(node);
    return blocks;
  }

  public measureUnwrapped(document: SheetDocument, font: string): { width: number; height: number } {
    return this.#measureBlocks(document, font).getUnwrappedSize();
  }

  public measureWrapped(document: SheetDocument, font: string, width: number): { width: number; height: number } {
    const blocks = this.#measureBlocks(document, font);
    const lines = blocks.calculateLayoutPerParagraph(Math.max(1, width - 2 * this.padding)).flat();
    return {
      width: lines.reduce((max, line) => Math.max(max, line.width), 0),
      height: lines.reduce((total, line) => total + line.height, 0),
    };
  }

  public prepare(
    context: SheetEmbeddedEditorContext,
    document: SheetDocument,
    selection: DocTextRange,
    cursorVisible: boolean,
    renderContext = context.renderContext,
    font = this.fontDescriptor,
    typingStyle?: RichTextInlineStyle,
    compositionProvider: DocCompositionProvider = this.#noComposition,
  ): DocPreparedEditorRenderLayout {
    this.#assertLive();
    const content = this.layout.materializeSnapshot(document);
    const compositionFont = resolveRichTextInsertionFont({
      font,
      document: content,
      position: selection.head,
      inlineStyles: this.inlineStyles,
      runRenderers: this.runRenderRegistry,
      ...(typingStyle ? { typingStyle } : {}),
    });
    return this.#withFont(renderContext, font, () =>
      this.#withFont(this.#measurementContext, font, () =>
        this.layout.prepareEditorRenderLayout({
          document: content,
          selection,
          origin: context.geometry.cellRect,
          minWidth: context.geometry.cellRect.width,
          minHeight: context.geometry.cellRect.height,
          padding: this.padding,
          fitContentWidth: false,
          horizontalAlign: context.horizontalAlign ?? 'left',
          verticalAlign: context.verticalAlign ?? 'center',
          font,
          compositionFont,
          cursorVisible,
          compositionProvider,
        }),
      ),
    );
  }

  /** Keep the first line visible when its glyphs are taller than a fixed-height cell. */
  public displayOffsetY(context: SheetEmbeddedEditorContext, prepared: DocPreparedEditorRenderLayout): number {
    const first = prepared.snapshot.lines[0];
    const height = context.geometry.cellRect.height;
    if (!first || first.height <= height) return 0;
    return (height - first.height) / 2 - (first.y - first.fontAscent);
  }

  public draw(
    context: SheetEmbeddedEditorContext,
    document: SheetDocument,
    selection: DocTextRange,
    renderContext: RenderContext,
    clipRect?: SheetEditorRect,
    cursorVisible = false,
    fontOverride?: string,
    typingStyle?: RichTextInlineStyle,
    compositionProvider: DocCompositionProvider = this.#noComposition,
  ): DocPreparedEditorRenderLayout {
    const font = fontOverride ?? this.#resolveContextFont(context);
    const prepared = this.#withFont(renderContext, font, () =>
      this.prepare(context, document, selection, cursorVisible, renderContext, font, typingStyle, compositionProvider),
    );
    const offset = compositionProvider === this.#noComposition ? this.displayOffsetY(context, prepared) : 0;
    const node = new RichTextContentNode({
      nodeKey: 'sheet-embedded-doc:content',
      rect: prepared.positionRect,
      lines: prepared.snapshot.lines,
      origin: { x: prepared.positionRect.x, y: prepared.positionRect.y + offset },
      font,
      lineRenderer: this.#lineRenderer,
    });
    node.drawScene(
      renderContext,
      clipRect ? new PositionRect(clipRect.x, clipRect.y, clipRect.width, clipRect.height) : void 0,
    );
    return prepared;
  }

  /** Paints the complete active edit surface, including selection, composition and caret. */
  public drawEditor(
    context: SheetEmbeddedEditorContext,
    document: SheetDocument,
    selection: DocTextRange,
    renderContext: RenderContext,
    cursorVisible = true,
    typingStyle?: RichTextInlineStyle,
  ): DocPreparedEditorRenderLayout {
    // Keep the requested blink phase when preparing the frame. The read-only
    // draw path hides the caret by default, so editing passes its visibility
    // explicitly before the caret node is painted.
    const prepared = this.draw(
      context,
      document,
      selection,
      renderContext,
      context.geometry.clipRect,
      cursorVisible,
      this.fontDescriptor,
      typingStyle,
      this.composition,
    );
    const rect = prepared.positionRect;
    new RichTextSelectionNode({
      nodeKey: 'sheet-embedded-doc:selection',
      rect,
      rects: prepared.selectionRects,
    }).drawScene(renderContext);
    const cursor = {
      x: rect.x + prepared.cursorRelative.x,
      y: rect.y + prepared.cursorRelative.y,
      height: prepared.cursorRelative.height,
    };
    new RichTextCompositionNode({
      nodeKey: 'sheet-embedded-doc:composition',
      rect,
      text: this.composition.getText(),
      font: this.composition.getFont(),
      anchor: { x: cursor.x, y: cursor.y, height: cursor.height || 10 },
      scroll: { x: 0, y: 0 },
      viewportOverlay: false,
    }).drawScene(renderContext);
    new RichTextCaretNode({
      nodeKey: 'sheet-embedded-doc:caret',
      rect,
      caret: {
        x: cursor.x,
        y: cursor.y,
        height: cursor.height || 10,
        visible: cursorVisible,
        pixelOffset: prepared.composingCaretPixelOffset,
      },
      scroll: { x: 0, y: 0 },
      viewportOverlay: false,
    }).drawScene(renderContext);
    return prepared;
  }

  public destroy(ownerToken?: object): void {
    if (this.#destroyed) return;
    if (this.#ownerToken && ownerToken !== this.#ownerToken) {
      throw new SearError('Sheet embedded runtime destruction requires its editor owner.');
    }
    this.#destroyed = true;
    this.sheetViews.dispose(this.#teardownToken);
    this.sheetPlugins.dispose(this.#teardownToken);
    this.layout.destroy(this.#teardownToken);
    this.cursor.clearCursor(this.#teardownToken);
    this.#readEditComposition = undefined;
    this.composition.clear(this.#teardownToken);
  }

  public pluginContext(document: SheetDocument): SheetEmbeddedEditorPluginContext {
    return Object.freeze({ document: lockSheetDocumentSnapshot(document) });
  }

  public viewContext(context: SheetEmbeddedEditorContext, document: SheetDocument): SheetEmbeddedEditorViewContext {
    return Object.freeze({ editor: context, document: lockSheetDocumentSnapshot(document) });
  }

  #withFont<T>(context: RenderContext, font: string, callback: () => T): T {
    context.save();
    context.setFont(font);
    try {
      return callback();
    } finally {
      context.restore();
    }
  }

  #resolveContextFont(context: SheetEmbeddedEditorContext): string {
    return createFontDescriptor({
      fontSize: context.defaultFontSize ?? this.fontSize,
      fontFamily: context.defaultFontFamily ?? this.fontFamily,
    });
  }

  #assertLive(): void {
    if (this.#destroyed) throw new SearError('SearCoreEditorAdapter runtime has been disposed.');
  }
}
