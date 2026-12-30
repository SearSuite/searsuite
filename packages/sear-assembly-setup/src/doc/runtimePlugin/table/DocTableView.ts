import { gridSelectionTokens, ThemePlugin } from '@searsuite/sear-render';
import { ReadDocTableCellAlignmentQuery, type SheetVerticalAlignment } from '@searsuite/sear-assembly-doc';
import { clipPositionRect, type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { DocViewRuntimeCapability } from '../../DocViewCapabilities';
import { ReadDocTableActionBoundsQuery, ReadDocTableSelectionBoundsQuery } from '../../DocViewQueries';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { defineDocCommand, defineDocQuery, type DocCommandBus, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { DocTableAttribute, DocTableNodeType, DocTableSelectionMode, DocNodeRegistry, type DocNodeId, type TableAttrs, type RichDocNode, type DocTableSelection } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { DocBlockLayoutRegistry } from '../../DocBlockLayoutRegistry';
import { docBlockMoveOffset, readDocBlockMoveProjection } from '../blockInteraction/DocBlockMovePreview';
import { DocView, type DocViewRuntime, type DocViewSetupContext } from '../../DocViewContracts';
import { CoordinateTransformer, type CoordinatePoint } from '@searsuite/sear-render-context';
import { beginHorizontalScrollbarDrag, HorizontalScrollbarPresentation, horizontalScrollbarHeight, HorizontalScrollbarNode, ViewportOverlayNode } from '@searsuite/sear-render-node';
import { type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { type DocPointerInput } from '../../DocInteractionRuntime';
import { ScrollPlugin, scrollUnitSize } from '@searsuite/sear-render-scroll';
import { addDocPointerStartCapture } from '../../DocRootEventListeners';
import { PlatformEventName } from '@searsuite/sear-foundation-platform';
import { DocVirtualLayoutStore } from '../../DocVirtualLayoutStore';
import { DocCaretViewKey, DocContentViewKey, DocSelectionViewKey } from '../../DocViewKeys';
import { CursorPlugin, PointerPlugin } from '@searsuite/sear-render-cursor';
import { TextShaper } from '@searsuite/sear-render-metrics';
import { ConfigEngine, defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { DocInputBindingRegistry } from '../../DocInputBindingRegistry';
import { DocTextLayoutMeasurer } from '../../DocTextLayoutMeasurer';
import { NativeDocTableInteraction, nativeTableHeaderRects } from './NativeDocTableInteraction';
import { measureNativeTableAutoFit } from './measureNativeTableAutoFit';
import { DocTableBlockRenderer } from './DocTableBlockRenderer';
import { createDocTableViewHost } from './DocTableViewCommandAdapter';
import { type DocTableViewSnapshot } from './DocTableViewProtocol';
import { ReadDocCommittedStateQuery } from '@searsuite/sear-assembly-doc-kernel';
import { layoutDocTable, layoutDocTableCell, layoutDocTableRow, nativeDocTableDefaultRowHeight, nativeDocTableDefaultVerticalAlignment, type NativeDocTableGeometry } from './layoutDocTable';

/** Resolves the current table alignment, including the active renderer's default. */
export const ReadRenderedDocTableCellAlignmentQuery = defineDocQuery<readonly number[], SheetVerticalAlignment | undefined>(
  'doc.view.table.cellAlignment.read',
);

const scrollNativeTable = defineDocCommand<{ readonly rank: number; readonly id: string; readonly offsetX: number }>('doc.table.scroll');
const refreshNativeTableChrome = defineDocCommand<void>('doc.table.refreshChrome');

/** Contributes native table layout while leaving schema and editing ownership in TablePlugin. */
@Injectable()
export class DocTableView extends DocView {
  public static readonly symbol = Symbol.for('DocTableView');
  #dispose: Array<() => void> = [];
  #revision = 0;
  #renderer: DocTableBlockRenderer | undefined;
  #nativeInteraction: NativeDocTableInteraction | undefined;
  #runtime: DocViewRuntime | undefined;
  #coordinates: CoordinateTransformer | undefined;
  #virtualLayouts: DocVirtualLayoutStore | undefined;
  #stopDrag: (() => void) | undefined;
  readonly #scrollbars = new Map<DocNodeId, HorizontalScrollbarPresentation>();
  #hoveredId: DocNodeId | undefined;
  #pointer: CoordinatePoint | undefined;

  public constructor() {
    super(new PluginKey('DocTableView'));
  }

  /** Registers table measurement only in this visual document editor. */
  public configure({ container, runtime }: DocViewSetupContext): void {
    const layouts = container.resolve<DocBlockLayoutRegistry>(DocBlockLayoutRegistry.symbol);
    const renderer = container.hasBinding(DocTableBlockRenderer.symbol)
      ? container.resolve<DocTableBlockRenderer>(DocTableBlockRenderer.symbol)
      : undefined;
    this.#renderer = renderer;
    this.#runtime = runtime;
    this.#coordinates = container.resolve<CoordinateTransformer>(CoordinateTransformer.symbol);
    this.#virtualLayouts = container.resolve(DocVirtualLayoutStore.symbol);
    this.#dispose = [
      layouts.register({
        nodeType: DocTableNodeType.Table,
        layout: (input) => {
          const topLevel = input.path.length === 1;
          const measured = renderer && topLevel ? { lines: [], ...renderer.measure(input.node, input.width) } : layoutDocTable(input);
          const footer = topLevel ? runtime.extensions.get(DocViewRuntimeCapability.TableChromeFooter)?.() ?? 0 : 0;
          return { ...measured, height: measured.height + footer };
        },
        ...(renderer ? {
          updateDocument: renderer.updateDocument.bind(renderer),
          retainVisibleBlocks: renderer.retainVisibleTables.bind(renderer),
          createBlock: (table, block, rect, committedSource) => {
            const snapshot: DocTableViewSnapshot = {
              revision: ++this.#revision,
              table: table as DocTableViewSnapshot['table'],
              ...(table === committedSource ? {} : { previewSource: committedSource }),
            };
            return renderer.createBlock(snapshot, block, { ...rect, height: renderer.measure(table, rect.width).height }, createDocTableViewHost(runtime.commands, runtime.queries, snapshot, block.index));
          },
        } : {}),
      }),
      layouts.register({ nodeType: DocTableNodeType.Row, layout: layoutDocTableRow }),
      layouts.register({ nodeType: DocTableNodeType.HeaderRow, layout: layoutDocTableRow }),
      layouts.register({ nodeType: DocTableNodeType.Cell, layout: layoutDocTableCell }),
    ];
    this.#dispose.push(runtime.extensions.register(DocViewRuntimeCapability.TableGridGeometry, (table, block) => {
      const projected = layouts.projectBlock(table as RichDocNode, block.index);
      if (renderer) return renderer.readGridGeometry(projected);
      const geometry = block.viewGeometry as NativeDocTableGeometry | undefined;
      if (!geometry) return undefined;
      const attrs = projected.attrs as TableAttrs;
      const axis = (boundaries: readonly number[], defaultSize: number) => ({ count: boundaries.length - 1, defaultSize,
        boundary: (count: number) => boundaries[count] });
      const body = { x: 0, y: geometry.contentTop, width: block.rect.width, height: geometry.contentHeight };
      const origin = runtime.layout.core.getDocRenderLayoutState()?.documentRect.x ?? 0;
      const headers = nativeTableHeaderRects(body, (this.#coordinates?.getVisibleWorldRect().x ?? 0) - origin);
      return {
        body, rowHeader: headers.rows, columnHeader: headers.columns,
        blockHeight: geometry.contentTop + geometry.contentHeight + (block.horizontalViewport ? horizontalScrollbarHeight : 0),
        rowHandleX: headers.rows.x + headers.rows.width / 2, columnHandleY: geometry.contentTop / 2,
        offsetX: block.horizontalViewport?.offsetX ?? 0,
        rows: axis(geometry.rowBoundaries, attrs[DocTableAttribute.RowHeights]?.defaultValue ?? nativeDocTableDefaultRowHeight),
        columns: axis(geometry.columnBoundaries, attrs[DocTableAttribute.ColumnWidths]?.defaultValue ?? geometry.contentWidth / Math.max(1, geometry.grid.columns)),
      };
    }));
    if (!renderer) {
      const textLayouts = container.resolve<DocTextLayoutMeasurer>(DocTextLayoutMeasurer.symbol);
      const nodes = container.resolve<DocNodeRegistry>(DocNodeRegistry.symbol);
      const config = container.resolve<ConfigEngine>(ConfigEngine.symbol);
      const theme = container.resolve<ThemePlugin>(ThemePlugin.symbol);
      this.#dispose.push(theme.register({ key: this.key.key, priority: 0, tokens: gridSelectionTokens }));
      this.#nativeInteraction = new NativeDocTableInteraction(
        runtime,
        this.#coordinates,
        (frame, axis, indices) => measureNativeTableAutoFit(frame, axis, indices, layouts, textLayouts, config, nodes),
        () => { if (!runtime.commands.isExecuting()) runtime.commands.run(refreshNativeTableChrome, undefined); },
        container.resolve(DocInputBindingRegistry.symbol),
        container.resolve(TextShaper.symbol),
        container.resolve(CursorPlugin.symbol),
        container.resolve(PointerPlugin.symbol),
        theme,
        (frame, delta) => { this.#scroll(frame.block, frame.offsetX + delta); },
      );
      runtime.extensions.register(DocViewRuntimeCapability.TableSelectionBounds,
        (selection) => this.#nativeInteraction?.readSelectionBounds(selection));
    }
  }

  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadRenderedDocTableCellAlignmentQuery, (tablePath) => queries.run(
      ReadDocTableCellAlignmentQuery, this.#renderer && tablePath.length === 1
        ? defaultSheetConfig.defaultCellVerticalAlign : nativeDocTableDefaultVerticalAlignment,
    ));
    queries.register(ReadDocTableSelectionBoundsQuery, (selection) => this.#readSelectionBounds(selection));
    queries.register(ReadDocTableActionBoundsQuery, (selection) => this.#readSelectionBounds(selection, true));
  }

  #readSelectionBounds(selection: DocTableSelection, actionHeader = false) {
    const coordinates = this.#coordinates;
    const bounds = this.#runtime?.extensions.get(DocViewRuntimeCapability.TableSelectionBounds)?.(selection);
    if (!coordinates || !bounds) return null;
    const anchor = actionHeader ? this.#actionAnchor(selection, bounds) : bounds;
    if (!anchor) return null;
    const visible = clipPositionRect(anchor, coordinates.getVisibleWorldRect());
    if (!visible) return null;
    const start = coordinates.worldToView(visible);
    const end = coordinates.worldToView({ x: visible.x + visible.width, y: visible.y + visible.height });
    return { ...start, width: end.x - start.x, height: end.y - start.y };
  }

  /** Both presentations supply their own grid and header geometry. The action anchor is a shared projection. */
  #actionAnchor(selection: DocTableSelection, bounds: PositionRectProps): PositionRectProps | undefined {
    if (selection.mode !== DocTableSelectionMode.Rows && selection.mode !== DocTableSelectionMode.Columns) return bounds;
    const runtime = this.#runtime;
    const layout = runtime?.layout.core.getDocRenderLayoutState();
    if (!runtime || !layout || selection.tablePath.length !== 1) return undefined;
    const index = selection.tablePath[0];
    const table = runtime.queries.run(ReadDocCommittedStateQuery, undefined).document[index];
    const block = layout.visibleBlocks.find((item) => item.index === index);
    const geometry = table && block && runtime.extensions.get(DocViewRuntimeCapability.TableGridGeometry)?.(table, block);
    if (!block || !geometry) return undefined;
    const origin = { x: layout.documentRect.x, y: layout.documentRect.y + block.rect.y };
    if (selection.mode === DocTableSelectionMode.Columns) {
      const header = geometry.columnHeader;
      return { x: bounds.x, y: origin.y + header.y, width: bounds.width, height: header.height };
    }
    const top = Math.max(bounds.y, this.#coordinates!.getVisibleWorldRect().y);
    if (top >= bounds.y + bounds.height) return undefined;
    const header = geometry.rowHeader;
    const axis = geometry.rows;
    // Locate the first visible selected row using the renderer's own measured axis.
    let low = 0, high = axis.count;
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2);
      if (origin.y + header.y + axis.boundary(middle) <= top) low = middle; else high = middle;
    }
    return { x: origin.x + header.x, y: top, width: header.width,
      height: origin.y + header.y + axis.boundary(low + 1) - top };
  }

  public registerCommands(commands: DocCommandBus): void {
    this.#nativeInteraction?.registerCommands(commands, this.key);
    commands.register(scrollNativeTable, ({ rank, id, offsetX }) => ({
      id: scrollNativeTable.id,
      execute: () => ({ pipeline: Pipeline.fromInvalidation(scrollNativeTable.id, DocContentViewKey)
        .addLocalAction(scrollNativeTable.id, () => this.#virtualLayouts?.scrollBlockHorizontally(rank, id, offsetX)) }),
    }));
    commands.register(refreshNativeTableChrome, () => ({
      id: refreshNativeTableChrome.id,
      execute: () => ({ pipeline: Pipeline.fromInvalidation(refreshNativeTableChrome.id, this.key) }),
    }));
  }

  #interactionPipeline(name: string): Pipeline {
    const pipeline = Pipeline.fromInvalidation(name, this.key);
    const views = this.#runtime?.layout.core.getViewExtensions();
    for (const key of [DocCaretViewKey, DocSelectionViewKey]) if (views?.get(key)) pipeline.invalidate(name, key);
    return pipeline;
  }

  public start({ container }: DocViewSetupContext): void {
    const runtime = this.#runtime;
    if (!runtime || runtime.events.engine.inputEnabled === false || this.#renderer) return;
    const root = runtime.render.context.getRoot();
    this.#dispose.push(
      container.resolve<ScrollPlugin>(ScrollPlugin.symbol).registerHorizontal(this.key.key, 100, (position, delta, unit) => {
        this.#pointer = position;
        const table = this.#refreshHover();
        const viewport = table?.block.horizontalViewport;
        if (!table || !viewport) return false;
        const scale = runtime.render.context.getViewScale();
        const size = scrollUnitSize(unit, 16, viewport.width * scale);
        return this.#scroll(table.block, viewport.offsetX + delta * size / scale);
      }),
      addDocPointerStartCapture(runtime.platform, root, (pointer) => {
        if (!this.#startScrollbarDrag(pointer)) this.#nativeInteraction?.start(pointer);
      }),
      container.resolve<DocInputBindingRegistry>(DocInputBindingRegistry.symbol).registerSurfacePointer(
        (name, _pointer, view) => {
          if (name !== PlatformEventName.MouseMove) return;
          this.#pointer = view;
          this.#refreshHover();
          this.#nativeInteraction?.move(view);
        },
        () => {
          this.#pointer = undefined;
          this.#refreshHover();
          this.#nativeInteraction?.leave();
        },
      ),
    );
  }

  #scrollbar(id: DocNodeId): HorizontalScrollbarPresentation | undefined {
    const runtime = this.#runtime;
    if (!runtime) return undefined;
    let scrollbar = this.#scrollbars.get(id);
    if (!scrollbar) {
      scrollbar = new HorizontalScrollbarPresentation(runtime.platform, () => {
        if (!runtime.commands.isExecuting()) runtime.commands.run(refreshNativeTableChrome, undefined);
      });
      this.#scrollbars.set(id, scrollbar);
    }
    return scrollbar;
  }

  #refreshHover() {
    const point = this.#pointer && this.#coordinates?.viewToWorld(this.#pointer);
    const table = this.#tableAt(point);
    const block = table?.block ?? this.#nativeInteraction?.readHeaderHoveredBlock(point);
    const id = block?.id;
    if (id !== this.#hoveredId) {
      const previous = this.#hoveredId;
      this.#hoveredId = id;
      if (previous) this.#scrollbars.get(previous)?.setHovered(false, false);
    }
    const viewport = block?.horizontalViewport;
    if (block && viewport) this.#scrollbar(block.id)?.setHovered(true, !!table && table.y >= viewport.contentHeight);
    return table;
  }

  public render(): ViewportOverlayNode[] {
    const runtime = this.#runtime;
    const layout = runtime?.layout.core.getDocRenderLayoutState();
    if (!runtime || !layout || this.#renderer) return [];
    if (this.#pointer || this.#hoveredId) this.#refreshHover();
    const preview = readDocBlockMoveProjection(runtime.queries);
    const moveOffset = (index: number) => docBlockMoveOffset(preview, index);
    const interaction = this.#nativeInteraction?.render(moveOffset) ?? [];
    if (!this.#scrollbars.size) return interaction;
    const visible = new Set(layout.visibleBlocks.filter((block) => block.horizontalViewport).map((block) => block.id));
    for (const [id, scrollbar] of this.#scrollbars) {
      if (!visible.has(id)) {
        scrollbar.dispose();
        this.#scrollbars.delete(id);
      }
    }
    return [...interaction, ...layout.visibleBlocks.flatMap((block) => {
      const viewport = block.horizontalViewport;
      const appearance = this.#scrollbars.get(block.id)?.appearance;
      if (!viewport || !appearance?.opacity) return [];
      const offset = moveOffset(block.index);
      const rect = { x: layout.documentRect.x + offset.x, y: layout.documentRect.y + block.rect.y + viewport.contentHeight + offset.y,
        width: viewport.width, height: horizontalScrollbarHeight };
      return [new ViewportOverlayNode({
        nodeKey: `${this.key.key}:scrollbar:${block.id}`,
        rect,
        offset: { x: -layout.scroll.x, y: -layout.scroll.y },
        layers: [{ nodes: [new HorizontalScrollbarNode(`${this.key.key}:thumb:${block.id}`,
          rect.x, rect.y, viewport.width, viewport.contentWidth, viewport.offsetX, appearance)] }],
      })];
    })];
  }

  #viewPoint(pointer: DocPointerInput): CoordinatePoint {
    const runtime = this.#runtime!;
    const offset = runtime.platform.readViewOffset(runtime.render.context.getRoot());
    return { x: pointer.viewX - offset.x, y: pointer.viewY - offset.y };
  }

  #tableAt(point: CoordinatePoint | undefined) {
    const layout = this.#runtime?.layout.core.getDocRenderLayoutState();
    if (!layout || !point) return undefined;
    const localX = point.x - layout.documentRect.x;
    const localY = point.y - layout.documentRect.y;
    const index = layout.layoutCache.blockIndex;
    const rank = index?.findIndexAt(localY);
    const block = rank === undefined ? layout.visibleBlocks.find((candidate) => candidate.rect.y <= localY && localY < candidate.rect.y + candidate.rect.height)
      : layout.layoutCache.getBlockByIndex(rank);
    if (!block?.horizontalViewport || localX < 0 || localX >= block.rect.width ||
      localY < block.rect.y || localY >= block.rect.y + block.horizontalViewport.contentHeight + horizontalScrollbarHeight) return undefined;
    return { block, x: localX, y: localY - block.rect.y };
  }

  #scroll(block: DocBlockLayout, requested: number): boolean {
    const viewport = block.horizontalViewport;
    if (!viewport) return false;
    const offsetX = Math.min(viewport.contentWidth - viewport.width, Math.max(0, requested));
    if (offsetX === viewport.offsetX) return false;
    this.#runtime?.commands.run(scrollNativeTable, { rank: block.index, id: block.id, offsetX });
    this.#scrollbar(block.id)?.showForScroll();
    return true;
  }

  #startScrollbarDrag(pointer: DocPointerInput): boolean {
    const runtime = this.#runtime;
    const view = this.#viewPoint(pointer);
    const table = this.#tableAt(this.#coordinates?.viewToWorld(view));
    const viewport = table?.block.horizontalViewport;
    if (!runtime || !table || !viewport || table.y < viewport.contentHeight || (pointer.button ?? 0) !== 0) return false;
    pointer.preventDefault();
    pointer.stopImmediatePropagation?.();
    this.#stopDrag?.();
    this.#pointer = view;
    const scrollbar = this.#scrollbar(table.block.id);
    scrollbar?.setHovered(true, true);
    scrollbar?.setDragging(true);
    const drag = beginHorizontalScrollbarDrag(viewport.width, viewport.contentWidth, viewport.offsetX, table.x);
    this.#scroll(table.block, drag.offsetX);
    const stop = runtime.input.drag.start({
      owner: 'doc.table.scrollbar',
      onCancel: () => { scrollbar?.setDragging(false); this.#stopDrag = undefined; },
      onMove: ({ view }) => {
        const layout = runtime.layout.core.getDocRenderLayoutState();
        const current = layout?.layoutCache.getBlockById(table.block.id);
        if (!layout || !current?.horizontalViewport || !this.#coordinates) return;
        const x = this.#coordinates.viewToWorld(view).x - layout.documentRect.x;
        this.#scroll(current, drag.toOffset(x));
      },
      onRelease: () => { scrollbar?.setDragging(false); this.#stopDrag = undefined; },
    });
    this.#stopDrag = () => { stop(); scrollbar?.setDragging(false); };
    return true;
  }

  /** Releases the table presentation contribution during editor teardown. */
  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#nativeInteraction?.destroy();
    this.#nativeInteraction = undefined;
    this.#stopDrag?.();
    this.#stopDrag = undefined;
    this.#dispose.forEach((dispose) => dispose());
    this.#dispose = [];
    for (const scrollbar of this.#scrollbars.values()) scrollbar.dispose();
    this.#scrollbars.clear();
    this.#hoveredId = undefined;
    this.#pointer = undefined;
    this.#renderer?.dispose();
    this.#renderer = undefined;
    this.#runtime = undefined;
    this.#virtualLayouts = undefined;
    this.#coordinates = undefined;
  }
}
