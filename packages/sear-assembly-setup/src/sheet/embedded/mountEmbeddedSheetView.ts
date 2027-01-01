import { assembleViews } from '../../ViewAssembly';
import { SheetCellEditScope } from '@searsuite/sear-render';
import { NavigateSheetTabCommand, SheetSelectionPlugin, SheetSelectionProjectionSymbol, type SheetSelectionProjection } from '@searsuite/sear-plugin-selection';
import { SheetCellMergePlugin } from '@searsuite/sear-plugin-cell-merge';
import { SheetCommandEffectRegistry, type SheetCommandBus, type SheetCommandClient, type SheetPlugin } from '@searsuite/sear-assembly-commands';
import { type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { createEmbeddedSheetKernel, type EmbeddedSheetState, type EmbeddedSheetPluginContribution } from '@searsuite/sear-assembly-sheet-kernel';
import { createSheetEmbeddedSearCoreEditor } from '@searsuite/sear-assembly-sheet-doc';
import { readSheetRowSizes, readSheetColumnSizes } from '@searsuite/sear-domain-sheet';
import { constrainEmbeddedSheetSize, measureEmbeddedSheet, readEmbeddedSheetGridGeometry } from './measureEmbeddedSheet';
import { CellTypeCatalog, registerBuiltinCellDefinitions } from '@searsuite/sear-domain-cell';
import { RichTextCellCommitStrategy, SheetCellStyleRegistry, sealCellExtensionWrites } from '@searsuite/sear-domain-cell-types';
import { RichTextInlineStyleRegistry } from '@searsuite/sear-domain-doc';
import { Container, Scope } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { PositionRect, clipPositionRect, type PositionRectProps, type Point } from '@searsuite/sear-foundation-rect';
import { DataStorage, MapDataStorageFactory } from '@searsuite/sear-foundation-storage';
import {
  CancelCellEditCommand,
  OpenCellEditorCommand,
  SheetCellEditorPlugin,
  type SheetDocumentInputCommandInput,
} from '@searsuite/sear-plugin-cell-editor';
import {
  getSheetRangePositionRect,
  createBuiltinSheetCellView,
  registerSheetCellStyleView,
  HandleCellEditorPointerCommand,
  SheetCellEditorView,
  type SheetCellEditorPointerInput,
  type SheetCellEditorViewRuntime,
  SheetCellMergeRender,
  SheetGridView,
  SheetSelectionView,
  ThemePlugin,
  type SheetGridRenderContext,
} from '@searsuite/sear-render';
import { CoordinateTransformer, RenderContext, type CoordinatePoint, type EventWithOffset } from '@searsuite/sear-render-context';
import { CoordinateEngine } from '@searsuite/sear-render-coord';
import { CursorPlugin, DragPlugin, PointerPlugin } from '@searsuite/sear-render-cursor';
import { type SheetPointerPosition } from '@searsuite/sear-render';
import { registerPresentationInfrastructure } from '../../PresentationInfrastructure';
import { ViewExtensionRegistry, type EventWithOffsetAndTarget } from '@searsuite/sear-render-event-engine';
import { ClipboardPlugin, FocusPlugin } from '@searsuite/sear-render-input';
import { TextShaper } from '@searsuite/sear-render-metrics';
import {
  type RenderLayer,
  beginHorizontalScrollbarDrag,
  HorizontalScrollbarPresentation,
  horizontalScrollbarHeight,
  HorizontalScrollbarNode,
  FixBoxNode,
  getSelectionGridLineGaps,
  HitColorRegistry,
  QuadTreeFactory,
  SceneGraph,
  Tree,
  type Node,
  type RenderNodeKey,
} from '@searsuite/sear-render-node';
import {
  CellRegion,
  SheetCellVisualReaderRegistry,
  SheetNodeFactory,
  SheetRenderCoordinatorManager,
  SheetRendererRegistry,
  type CellProperties,
} from '@searsuite/sear-render-registry';
import { ScrollManager } from '@searsuite/sear-render-scroll';
import { SheetEmbeddedEditor } from '@searsuite/sear-sheet-editor-contract';
import { registerSheetGridViews } from '../runtimePlugin/render/registerSheetViews';
import { EmbeddedSheetPointerCapture } from './EmbeddedSheetPointerCapture';
import { ScopedCursorEngine } from '@searsuite/sear-render-cursor';
import { DefaultEmbeddedSheetPlugins, DefaultEmbeddedSheetViews, type EmbeddedSheetViewImplementation, type EmbeddedSheetView } from './EmbeddedSheetViewExtensions';
import { sealViewWrites } from '../../sealViewWrites';
import { mountEmbeddedSheetSelection } from './mountEmbeddedSheetSelection';
import { defineSheetCommand, LocalActionCommand } from '@searsuite/sear-assembly-commands';
import { registerSheetScrollCommands } from '../SheetViewportCommands';
import { CancelCutRangeCommand, SheetClipboardCutSession } from '@searsuite/sear-plugin-clipboard';
import { createSheetClipboardActions } from '../runtimePlugin/clipboard/SheetClipboardActions';
import { createSheetTextClipboardHandlers } from '../runtimePlugin/clipboard/createSheetTextClipboardHandlers';

/** Services a parent editor provides to a retained embedded Sheet presentation. */
export interface EmbeddedSheetHost {
  /** Borrow the parent context for rendering the embedded grid. */
  readonly renderContext: RenderContext;
  /** Optional projection of the host's selection into Sheet coordinates. */
  readonly selectionProjection?: SheetSelectionProjection;
  /** Install host-specific commands on the child Sheet bus. */
  readonly registerCommands?: (commands: SheetCommandBus) => void;
  /** Text shaping service shared with the surrounding document. */
  readonly textShaper: TextShaper;
  /** Host platform used to schedule work and resolve input services. */
  readonly platform: Platform;
  /** Request a host repaint for transient selection or gesture changes. */
  readonly requestInteractionRender: () => void;
  /** Request a host refresh after the child content changes. */
  readonly requestContentRender: () => void;
  /** Host cursor owner to receive the child surface's scoped cursor claims. */
  readonly cursorPlugin?: CursorPlugin | undefined;
  /** Host drag service through which the child can capture a gesture. */
  readonly dragPlugin?: DragPlugin | undefined;
  /** Additional business contributions for this embedded grid. */
  readonly plugins?: readonly EmbeddedSheetPluginContribution[] | undefined;
  /** Additional view implementations mounted in the child's own container. */
  readonly viewExtensions?: readonly EmbeddedSheetViewImplementation[] | undefined;
}

/** A retained Sheet viewport gets its available logical width from the owning content layout. */
const resizeEmbeddedSheetViewport = defineSheetCommand<number>('view.resizeEmbeddedViewport');

/** Mounts the shared Sheet grid and headers on the host's paint surface. */
export function mountEmbeddedSheetView(
  host: EmbeddedSheetHost,
  size: { readonly width: number; readonly height: number },
  projection: EmbeddedSheetState,
  headerOffset: Readonly<{ x: number; y: number }>,
  viewportWidth = size.width,
) {
  const container = new Container();
  const lifecycle = new EditorLifecycleStack();
  lifecycle.add(() => container.reset());
  try {
    return assembleEmbeddedSheetView(container, lifecycle, host, size, projection, headerOffset, viewportWidth);
  } catch (error) {
    lifecycle.dispose();
    throw error;
  }
}

function assembleEmbeddedSheetView(
  container: Container,
  lifecycle: EditorLifecycleStack,
  host: EmbeddedSheetHost,
  size: { readonly width: number; readonly height: number },
  projection: EmbeddedSheetState,
  headerOffset: Readonly<{ x: number; y: number }>,
  viewportWidth: number,
) {
  let surface = new PositionRect(0, 0, size.width, size.height);
  container.registerBorrowedInstance(RenderContext.symbol, host.renderContext);
  container.registerBorrowedInstance(TextShaper.symbol, host.textShaper);
  container.registerBorrowedInstance(Platform.symbol, host.platform);
  if (host.selectionProjection) container.registerBorrowedInstance(SheetSelectionProjectionSymbol, host.selectionProjection);
  const business = createEmbeddedSheetKernel(container, projection, {
    sheetOffsetX: headerOffset.x,
    sheetOffsetY: headerOffset.y,
    minRowSize: 1,
    minColumnSize: 1,
  }, (catalog, strategies) => {
    // Doc table cells are rich-text documents, even when their text resembles a number or formula.
    registerBuiltinCellDefinitions(catalog);
    const richText = new RichTextCellCommitStrategy();
    strategies.register({ key: richText.key, priority: richText.priority, matches: () => true, commit: richText.commit.bind(richText) });
  }, host.plugins ?? DefaultEmbeddedSheetPlugins);
  lifecycle.add(() => business.dispose());
  const { configEngine, dataEngine, commands, queries, observations } = business;
  const client: SheetCommandClient = { commands, queries, observations };
  container.registerInstance(
    DataStorage.symbol,
    new MapDataStorageFactory<RenderNodeKey, Node<CellProperties>>().create(),
  );
  const tree = new QuadTreeFactory().create(surface, 16);
  container.registerInstance(Tree.symbol, tree);
  container.registerInstance(HitColorRegistry.symbol, new HitColorRegistry());
  const cellEditor = createSheetEmbeddedSearCoreEditor({
    plugins: [],
    viewExtensions: [],
    inlineStyleContributions: () => container.resolve<RichTextInlineStyleRegistry>(RichTextInlineStyleRegistry.symbol).getContributions(),
    createTextShaper: () => host.textShaper,
    embeddedDocConfig: {
      fontSize: defaultSheetConfig.sheetCellFontSize,
      fontFamily: defaultSheetConfig.sheetCellFontFamily,
    },
  });
  container.registerInstance(SheetEmbeddedEditor.symbol, cellEditor);
  const scene = new SceneGraph<CellProperties>(container);
  lifecycle.add(() => scene.dispose());
  const coordinator = new SheetRenderCoordinatorManager(
    new SheetNodeFactory(),
    new SheetRendererRegistry<CellProperties>(),
    { getFormulaResult: () => undefined },
    host.platform,
  );
  const types = container.resolve<CellTypeCatalog>(CellTypeCatalog.symbol);
  const cellView = createBuiltinSheetCellView(coordinator, types);
  lifecycle.add(() => cellView.destroyView?.());
  const scrollManager = new ScrollManager(0, 0);
  lifecycle.add(() => scrollManager.destroy());
  const geometry = {
    get rowSizes() { return readSheetRowSizes(dataEngine)!; },
    get columnSizes() { return readSheetColumnSizes(dataEngine)!; },
  };
  const runtime: SheetGridRenderContext = {
    configEngine,
    dataEngine,
    getDataEngine: () => dataEngine,
    renderEngine: { renderCoordinatorManager: coordinator, scrollManager },
  };
  const visuals = new SheetCellVisualReaderRegistry();
  container.registerInstance(SheetCellVisualReaderRegistry.symbol, visuals);
  container.registerInstance(SheetRenderCoordinatorManager.symbol, coordinator);
  lifecycle.add(registerSheetCellStyleView(visuals, container.resolve(SheetCellStyleRegistry.symbol)));
  lifecycle.add(visuals.register({
    id: 'embedded-sheet.grid-borders',
    properties: ['borderEdges', 'borderWidthInViewUnits'],
    read: ({ rowIndex, columnIndex }) => ({
      borderEdges: { left: columnIndex === 0, top: rowIndex === 0 },
      borderWidthInViewUnits: true,
    }),
  }));
  const capture = new EmbeddedSheetPointerCapture(host.dragPlugin);
  const cursorScope = new ScopedCursorEngine(host.cursorPlugin, 100);
  const sealPresentation = registerPresentationInfrastructure(container, lifecycle, host.renderContext.getRenderTarget(), {
    adapters: {},
    embedded: { cursor: cursorScope, capture },
  });
  registerSheetGridViews(container);
  const grid = container.resolve<SheetGridView>(SheetGridView.symbol);
  const merges = container.resolve<SheetCellMergeRender>(SheetCellMergeRender.symbol);
  let previous: PositionRectProps | undefined;
  let contentDirty = false;
  function invalidateContent(): void {
    contentDirty = true;
    // The host owns the actual draw surface and coalesces content and overlay requests.
    host.requestContentRender();
  }
  // The Sheet owns its horizontal viewport; the parent Doc clips the visible vertical slice.
  const editorViewport = new ScrollManager(Math.min(size.width, viewportWidth), size.height);
  editorViewport.setContentBoundary(size.width - viewportWidth, 0);
  registerSheetScrollCommands(commands, editorViewport);
  const scrollbar = new HorizontalScrollbarPresentation(host.platform, host.requestInteractionRender);
  lifecycle.add(() => editorViewport.destroy());
  lifecycle.add(() => scrollbar.dispose());
  lifecycle.add(editorViewport.subscribeScroll(() => {
    scrollbar.showForScroll();
    invalidateContent();
  }));
  function viewportRect(): PositionRect {
    const [width, height] = editorViewport.getShape();
    return new PositionRect(0, 0, width, height);
  }
  function resizeViewport(width: number): void {
    const next = constrainEmbeddedSheetSize(surface, width);
    const [currentWidth, currentHeight] = editorViewport.getShape();
    const [maxX] = editorViewport.getContentBoundary();
    // Layout can bind the same retained Sheet repeatedly. Only a changed logical viewport requires a command.
    if (width === viewportWidth && next.width === currentWidth && surface.height === currentHeight
      && maxX === surface.width - next.width) return;
    commands.run(resizeEmbeddedSheetViewport, width);
  }
  commands.register(resizeEmbeddedSheetViewport, (width) =>
    new LocalActionCommand(resizeEmbeddedSheetViewport.id, () => applyViewportResize(width)));
  function applyViewportResize(width: number): void {
    viewportWidth = width;
    const next = constrainEmbeddedSheetSize(surface, width);
    editorViewport.resize(next.width, surface.height);
    editorViewport.setContentBoundary(surface.width - next.width, 0);
  }
  function toWorldPoint(point: CoordinatePoint): CoordinatePoint {
    return { x: point.x + editorViewport.getState().x, y: point.y };
  }
  function scrollToHorizontal(offset: number): boolean {
    const before = editorViewport.getState().x;
    editorViewport.requestScrollTo(offset, 0);
    return editorViewport.getState().x !== before;
  }
  const coordinates = new CoordinateTransformer(editorViewport, host.renderContext, host.renderContext);
  const editorRuntime: SheetCellEditorViewRuntime & SheetPresentationContext = {
    configEngine,
    dataEngine,
    getDataEngine: () => dataEngine,
    getStage: () => scene,
    renderEngine: { renderContext: host.renderContext, scrollManager: editorViewport, renderCoordinatorManager: coordinator },
    requestRender: () => host.requestInteractionRender(),
    refreshViewport: invalidateContent,
  };
  const selectionView = new SheetSelectionView(
    container.resolve(SheetSelectionPlugin.symbol), container.resolve(SheetCellMergePlugin.symbol),
    undefined, undefined, undefined, undefined, container.resolve(DragPlugin.symbol), undefined, undefined, commands, queries,
    container.resolve(ThemePlugin.symbol),
  );
  container.registerInstance(SheetSelectionView.symbol, selectionView);
  lifecycle.add(() => selectionView.destroyView());
  selectionView.registerCommands(commands);
  selectionView.registerEffects(container.resolve(SheetCommandEffectRegistry.symbol));
  selectionView.initializeView(editorRuntime);
  container.registerInstance(CoordinateTransformer.symbol, coordinates);
  container.registerInstance(ScrollManager.symbol, editorViewport);
  container.register(CoordinateEngine.symbol, CoordinateEngine, Scope.Singleton);
  const views = new ViewExtensionRegistry<SheetPresentationContext, CellProperties>();
  container.registerBorrowedInstance(ViewExtensionRegistry.symbol, views);
  const assembly = assembleViews<EmbeddedSheetView, void, void>(
    container, lifecycle, {}, views, host.viewExtensions ?? DefaultEmbeddedSheetViews, undefined,
    () => views.register(container.resolve<CoordinateEngine>(CoordinateEngine.symbol)),
  );
  host.registerCommands?.(commands);
  assembly.configure(undefined, { commands, queries, observations });
  const owner = container.resolve<SheetCellEditorPlugin>(SheetCellEditorPlugin.symbol);
  const editingView = new SheetCellEditorView(owner, {
    platform: host.platform,
    coordinates,
    embeddedEditor: container.resolve<SheetEmbeddedEditor>(SheetEmbeddedEditor.symbol),
    textShaper: host.textShaper,
    cursor: container.resolve<CursorPlugin<SheetPointerPosition>>(CursorPlugin.symbol),
    pointer: container.resolve<PointerPlugin<SheetPointerPosition>>(PointerPlugin.symbol),
    focus: container.resolve<FocusPlugin>(FocusPlugin.symbol),
    commands,
  });
  container.registerInstance(SheetCellEditorView.symbol, editingView);
  lifecycle.add(() => editingView.destroyView());
  editingView.bindCore(editorRuntime);
  editingView.registerCommands(commands);
  let lastRows = geometry.rowSizes;
  let lastColumns = geometry.columnSizes;
  const stopPublications = business.registerPublicationConsumer((publication) => {
    const rows = geometry.rowSizes;
    const columns = geometry.columnSizes;
    if (rows !== lastRows || columns !== lastColumns) {
      contentDirty = true;
      lastRows = rows;
      lastColumns = columns;
      const nextSize = measureEmbeddedSheet(rows, columns, headerOffset);
      if (nextSize.width !== surface.width || nextSize.height !== surface.height) {
        surface = new PositionRect(0, 0, nextSize.width, nextSize.height);
        tree.updateBoundary(surface);
        resizeViewport(viewportWidth);
      }
    }
    if ([...publication.changes.keys()].some((owner) => (owner as SheetPlugin<unknown>).interactionOnly !== true) ||
      publication.effect?.projections.some((key) => key.key === grid.key.key || key.key === merges.key.key)) {
      contentDirty = true;
    }
    editingView.onCommit();
    views.forEach((view) => view.onCommit?.(editorRuntime));
    if (views.getAll().some((view) => view.invalidatesRetainedViews)) invalidateContent();
    if (!owner.isEditing()) scene.markRemovePluginNode(editingView.key.key, { markDirty: false });
  });
  lifecycle.add(stopPublications);
  lifecycle.add(() => {
    if (owner.isEditing()) commands.run(CancelCellEditCommand, undefined);
  });

  const editing = {
    isEditing: () => owner.isEditing(),
    readAnchor: () => owner.isEditing() ? owner.getState()[0].getPoint(0) : undefined,
    readSelection: () => owner.readEditModel()?.getSelection(),
    contains(point: { x: number; y: number }): boolean {
      const rect = editingView.getEditRect();
      return !!rect && point.x >= headerOffset.x && contains(rect, toWorldPoint(point));
    },
    open(cell: readonly [number, number], pointer?: SheetCellEditorPointerInput): boolean {
      if (!owner.isEditing()) commands.run(OpenCellEditorCommand, { row: cell[0], column: cell[1] });
      if (pointer && owner.isEditing()) commands.run(HandleCellEditorPointerCommand, { ...pointer, point: toWorldPoint(pointer.point) });
      return owner.isEditing();
    },
    input(input: SheetDocumentInputCommandInput): void {
      editingView.handleDocumentInput(input);
    },
    pointer(input: SheetCellEditorPointerInput): void {
      commands.run(HandleCellEditorPointerCommand, { ...input, point: toWorldPoint(input.point) });
    },
    getCaret: () => {
      const caret = editingView.getEditCaret();
      return caret && { x: caret.x - editorViewport.getState().x, y: caret.y };
    },
    readSelectedText: () => owner.readSelectedCellEditText(),
    render(): RenderLayer[] {
      scene.addPluginNode(editingView.key.key, editingView.render(editorRuntime), { markDirty: false });
      return sceneLayers(scene.query(surface).filter((node) => node.properties.isEdit === true), viewportRect());
    },
  };
  let clipboardActive = true;
  lifecycle.add(() => { clipboardActive = false; });
  const clipboardActions = createSheetClipboardActions(commands, queries, editing.input, () => clipboardActive);
  const native = createSheetTextClipboardHandlers(clipboardActions, host.platform, host.requestInteractionRender);
  const clipboardPlugin = container.resolve<ClipboardPlugin>(ClipboardPlugin.symbol);
  lifecycle.add(clipboardPlugin.register({ key: 'sheet.grid', priority: 10, handlers: native }));
  lifecycle.add(clipboardPlugin.register({ key: 'sheet.edit', scope: SheetCellEditScope, priority: 100, handlers: native }));
  const clipboard = clipboardPlugin.input;
  const cutSession = container.resolve<SheetClipboardCutSession>(SheetClipboardCutSession.symbol);

  cellEditor.initialize({
    renderContext: host.renderContext,
    isCommandExecuting: commands.isExecuting,
    geometry: { cellRect: surface, toLocalPoint: (point) => point, toSheetPoint: (point) => point },
    documentAccessor: { read: () => [], commit: () => {} },
  });
  cellView.initializeView?.(runtime);
  for (const { key, config } of [...grid.registerConfig(), ...merges.registerConfig(), ...editingView.registerConfig()]) {
    configEngine.registerConfig(key, config);
  }
  views.forEach((view) => {
    for (const { key, config } of view.registerConfig?.() ?? []) configEngine.registerConfig(key, config);
  });
  views.forEach((view) => view.initializeView?.(editorRuntime));
  const assertWrite = business.seal();
  sealPresentation(assertWrite);
  sealCellExtensionWrites(visuals, assertWrite);
  sealViewWrites(views, assertWrite);
  selectionView.enforceRuntimeWriteBoundary(assertWrite);
  editorViewport.enforceCommandBoundary(commands.isExecuting.bind(commands));

  function prepareContent(visible: PositionRectProps): void {
    // The scrollbar belongs to the host frame. Retain the same grid and header parents
    // for the interaction and content passes even when the frame includes that strip.
    const height = Math.min(visible.height, surface.height - visible.y);
    if (height <= 0) return;
    const rect = height === visible.height ? visible : { ...visible, height };
    if (!contentDirty && previous && previous.x === rect.x && previous.y === rect.y &&
      previous.width === rect.width && previous.height === rect.height) return;
    scrollManager.resize(rect.width, rect.height);
    scrollManager.setPosition(rect.x + editorViewport.getState().x, rect.y);
    if (contentDirty) {
      scene.markRemovePluginNode(grid.key.key, { markDirty: false });
      scene.markRemovePluginNode(merges.key.key, { markDirty: false });
    }
    scene.updateViewportNodes(grid.key.key, grid.renderScrolled(runtime, scene.getPluginNodes(grid.key.key)));
    if (!previous || contentDirty) {
      scene.addPluginNode(merges.key.key, merges.render(runtime, headerOffset), { markDirty: false });
    }
    const renderRuntime: SheetPresentationContext = {
      ...editorRuntime,
      renderEngine: { ...editorRuntime.renderEngine, scrollManager },
    };
    for (const view of renderingViews(true)) {
      if (!contentDirty && previous && view.renderScrolled) {
        const nodes = scene.getPluginNodes(view.key.key);
        scene.updateViewportNodes(view.key.key, view.renderScrolled(renderRuntime, nodes));
      } else {
        scene.markRemovePluginNode(view.key.key, { markDirty: false });
        scene.addPluginNode(view.key.key, view.render?.(renderRuntime) ?? [], { markDirty: false });
      }
    }
    contentDirty = false;
    previous = rect;
  }

  function contains(rect: PositionRectProps, point: CoordinatePoint): boolean {
    return point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height;
  }

  function hit(point: CoordinatePoint): Node<CellProperties> | null {
    if (!contains(viewportRect(), point)) return null;
    if (!previous || !contains(previous, point)) prepareContent({ ...point, width: 1, height: 1 });
    else if (contentDirty) prepareContent(previous);
    const fixed = point.x < headerOffset.x;
    const world = fixed ? point : toWorldPoint(point);
    return scene.query(new PositionRect(world.x, world.y, 1, 1)).reverse().find(
      (node) => node.properties.type !== undefined && !node.properties.skipHit &&
        isFixedHorizontal(node) === fixed && contains(node.positionRect, world),
    ) ?? null;
  }

  let lastPointer: EventWithOffsetAndTarget<CellProperties> | undefined;
  const selection = mountEmbeddedSheetSelection(selectionView, editorRuntime, queries, headerOffset);

  function selectionPoint(point: CoordinatePoint) {
    const target = hit(point)?.properties;
    if (!target) return undefined;
    const region = target.region;
    return { row: target.startRowIndex ?? 0, column: target.startColIndex ?? 0, region };
  }


  function leavePointer(): void {
    scrollbar.setHovered(false, false);
    if (!lastPointer) return;
    const event = { ...lastPointer, target: null };
    lastPointer = undefined;
    try {
      views.dispatchInput('mouseLeave', editorRuntime, event);
    } finally {
      cursorScope.deactivate();
    }
  }
  lifecycle.add(leavePointer);
  lifecycle.add(() => business.beginTeardown());
  function renderingViews(retained: boolean) {
    return views.getAll().filter((view) => typeof view.render === 'function' &&
      (view.retainOnInteractionChange === true) === retained);
  }
  const unsubscribeViews = views.subscribeRemovals((view) => scene.markRemovePluginNode(view.key.key, { markDirty: false }));
  lifecycle.add(unsubscribeViews);
  function isViewNode(node: Node<CellProperties>, keys: ReadonlySet<RenderNodeKey>): boolean {
    let origin: Node<CellProperties> | null = node;
    while (origin) {
      if (keys.has(origin.nodeKey)) return true;
      origin = origin.parentKey === null ? null : scene.getNodeByNodeKey(origin.parentKey);
    }
    return false;
  }

  function isFixedHorizontal(node: Node<CellProperties>): boolean {
    return node.sticky && node.left !== undefined;
  }

  function queryVisible(rect: PositionRectProps): Node<CellProperties>[] {
    const x = editorViewport.getState().x;
    const moving = scene.query(new PositionRect(rect.x + x, rect.y, rect.width, rect.height));
    if (x === 0) return moving;
    const fixed = scene.query(new PositionRect(rect.x, rect.y, rect.width, rect.height))
      .filter(isFixedHorizontal);
    return [...moving.filter((node) => !isFixedHorizontal(node)), ...fixed].sort((a, b) => a.depth - b.depth);
  }

  function sceneLayers(nodes: readonly Node<CellProperties>[], clip: PositionRectProps): RenderLayer[] {
    const x = editorViewport.getState().x;
    if (x === 0) return [{ clip, nodes }];
    const left = Math.max(clip.x, headerOffset.x);
    const right = Math.min(clip.x + clip.width, viewportRect().width);
    return [
      {
        clip: { x: left, y: clip.y, width: Math.max(0, right - left), height: clip.height },
        offset: { x: -x, y: 0 },
        nodes: nodes.filter((node) => !isFixedHorizontal(node)),
      },
      { clip, nodes: nodes.filter(isFixedHorizontal) },
    ];
  }

  return {
    selection,
    navigateTab(backward: boolean): boolean {
      if (editing.isEditing()) editingView.navigateTab(backward);
      else if (selection.readActiveCell()) commands.run(NavigateSheetTabCommand, { backward });
      else return false;
      return true;
    },
    selectionPoint,
    readGridGeometry: () => readEmbeddedSheetGridGeometry(geometry.rowSizes, geometry.columnSizes,
      headerOffset, viewportRect().width, editorViewport.getState().x),
    /** Reveal an endpoint without disturbing a user's independent scroll when the selection is unchanged. */
    revealCell(point: Point): void {
      const rect = getSheetRangePositionRect(point, point, { ...geometry, offsetX: headerOffset.x, offsetY: headerOffset.y });
      const width = viewportRect().width - headerOffset.x;
      if (!rect || width <= 0) return;
      const current = editorViewport.getState().x;
      const left = rect.x - headerOffset.x;
      const next = Math.min(left, Math.max(current, left + Math.min(width, rect.width) - width));
      if (next !== current) scrollToHorizontal(next);
    },
    readRangeBounds(start: Point, end: Point): PositionRectProps | undefined {
      const rect = getSheetRangePositionRect(start, end, { ...geometry, offsetX: headerOffset.x, offsetY: headerOffset.y });
      if (!rect) return undefined;
      const viewport = viewportRect();
      return clipPositionRect({ x: rect.x - editorViewport.getState().x, y: rect.y, width: rect.width, height: rect.height },
        { x: headerOffset.x, y: headerOffset.y, width: viewport.width - headerOffset.x, height: viewport.height - headerOffset.y });
    },
    editing,
    clipboard,
    cancelInteraction(): boolean {
      return views.getAll().some((view: EmbeddedSheetView) => view.cancelInteraction?.() === true);
    },
    cancelCut(): boolean {
      if (!cutSession.getPending() || !commands.has(CancelCutRangeCommand)) return false;
      commands.run(CancelCutRangeCommand, undefined);
      host.requestInteractionRender();
      return true;
    },
    getSize: (availableWidth = Infinity) => constrainEmbeddedSheetSize(surface, availableWidth),
    resizeViewport,
    scrollHorizontally(delta: number): boolean {
      return scrollToHorizontal(editorViewport.getState().x + delta / host.renderContext.getViewScale());
    },
    startScrollbarDrag(point: CoordinatePoint) {
      const viewport = viewportRect();
      if (viewport.width >= surface.width || point.y < surface.height || point.y >= surface.height + horizontalScrollbarHeight) return undefined;
      const drag = beginHorizontalScrollbarDrag(viewport.width, surface.width, editorViewport.getState().x, point.x);
      scrollbar.setHovered(true, true);
      scrollbar.setDragging(true);
      scrollToHorizontal(drag.offsetX);
      return {
        move: (next: CoordinatePoint) => { scrollToHorizontal(drag.toOffset(next.x)); },
        end: () => scrollbar.setDragging(false),
      };
    },
    ...client,
    /** Translates a host pointer event and dispatches it to registered Sheet views. */
    dispatchPointer(
      name: string,
      point: CoordinatePoint,
      origin: Omit<EventWithOffset, 'offsetX' | 'offsetY'>,
      mapHostViewToWorld: (view: CoordinatePoint) => CoordinatePoint | undefined,
    ): boolean {
      capture.bindCoordinates((hostView) => {
        const localWorld = mapHostViewToWorld(hostView);
        return localWorld && coordinates.worldToView(localWorld, { x: 0, y: 0 });
      });
      const view = coordinates.worldToView(point, { x: 0, y: 0 });
      const viewport = viewportRect();
      const hover = viewport.width < surface.width && point.x >= 0 && point.x < viewport.width &&
        point.y >= 0 && point.y < surface.height + horizontalScrollbarHeight;
      scrollbar.setHovered(hover, hover && point.y >= surface.height);
      const event = { origin: { ...origin, offsetX: view.x, offsetY: view.y }, target: hit(point) };
      const entered = !lastPointer;
      lastPointer = event;
      if (entered) {
        cursorScope.activate();
        if (!views.dispatchInput('mouseEnter', editorRuntime, event)) return false;
      }
      return views.dispatchInput(name, editorRuntime, event);
    },
    leavePointer,
    get hasViewRendering() { return renderingViews(false).length > 0 || scrollbar.appearance.opacity > 0; },
    /** Projects sticky decorations, interaction overlays and the scrollbar in presentation order. */
    renderViews(active: boolean, visible?: PositionRectProps): RenderLayer[] {
      // Hit tests and dirty clips can narrow the retained scene to one cell. Restore
      // the visible slice before painting sticky headers over that scene.
      if (visible) prepareContent(visible);
      const layers: RenderLayer[] = [];
      const thumb = scrollbar.appearance.opacity > 0 ? [{
        nodes: [new HorizontalScrollbarNode('sheet:scrollbar', 0, surface.height, viewportRect().width,
          surface.width, editorViewport.getState().x, scrollbar.appearance)],
      }] : [];
      const contributions = renderingViews(false);
      if (!contributions.length) return thumb;
      const renderRuntime: SheetPresentationContext = {
        ...editorRuntime,
        isSelectionActive: active,
        renderEngine: { ...editorRuntime.renderEngine, scrollManager },
      };
      const keys = new Set<RenderNodeKey>();
      for (const view of contributions) {
        scene.addPluginNode(view.key.key, view.render?.(renderRuntime) ?? [], { markDirty: false });
        for (const node of scene.getPluginNodes(view.key.key)) keys.add(node.nodeKey);
      }
      const sceneNodes = scene.query(surface);
      const nodes = sceneNodes.filter((node) => isViewNode(node, keys));
      const paintStickyLayer = nodes.some((node) => node.sticky && node.properties.isEdit !== true);
      const viewNodes = new Set(nodes);
      const overlays = new Set(nodes.filter((node) => node.properties.isEdit === true));
      // Interaction overlays can extend beyond the current Sheet geometry during a gesture.
      for (const key of keys) {
        const node = scene.getNodeByNodeKey(key);
        if (node?.properties.isEdit === true) overlays.add(node);
      }
      // Sticky decorations and retained headers share one depth-ordered layer.
      layers.push(...sceneLayers(sceneNodes.filter((node) => node.properties.isEdit !== true &&
        (viewNodes.has(node) || (paintStickyLayer && node.sticky))), viewportRect()));
      if (overlays.size) {
        const viewport = viewportRect();
        let top = viewport.y;
        let bottom = viewport.height;
        for (const node of overlays) {
          top = Math.min(top, node.y - node.strokeWidth);
          bottom = Math.max(bottom, node.y + node.height + node.strokeWidth);
        }
        // Allow vertical resize guides to extend past the table while retaining its width constraint.
        layers.push(...sceneLayers([...overlays].sort((a, b) => a.depth - b.depth),
          new PositionRect(0, top, viewport.width, bottom - top)));
      }
      return [...layers, ...thumb];
    },
    renderContent(visible: PositionRectProps): RenderLayer[] {
      const contentHeight = Math.min(visible.height, surface.height - visible.y);
      if (contentHeight > 0) {
        const content = { ...visible, height: contentHeight };
        // A partial repaint must not replace parents borrowed by an already prepared overlay.
        if (contentDirty || !previous || content.x < previous.x || content.y < previous.y ||
            content.x + content.width > previous.x + previous.width ||
            content.y + content.height > previous.y + previous.height) prepareContent(content);
        const overlayKeys = new Set(renderingViews(false).flatMap((view) => scene.getPluginNodes(view.key.key).map((node) => node.nodeKey)));
        const nodes = queryVisible(content).filter((node) => node.properties.isEdit !== true &&
          (!overlayKeys.size || !isViewNode(node, overlayKeys)));
        return sceneLayers(nodes, content);
      }
      return [];
    },
    /** Projects grid lines from the same visible Sheet cell scene used for painting. */
    getSelectionMaskGaps(visible: PositionRectProps, pixel: number): readonly PositionRectProps[] {
      const viewport = viewportRect();
      const x = Math.max(headerOffset.x, visible.x);
      const y = Math.max(headerOffset.y, visible.y);
      const width = Math.min(viewport.width, visible.x + visible.width) - x;
      const height = Math.min(surface.height, visible.y + visible.height) - y;
      if (width <= 0 || height <= 0) return [];
      const clip = { x, y, width, height };
      prepareContent(visible);
      const offsetX = editorViewport.getState().x;
      return queryVisible(clip).flatMap((node) => {
        const properties = node.properties;
        if (properties.region !== CellRegion.Grid || properties.isEdit || !(node instanceof FixBoxNode) || !node.stroke) return [];
        const rect = { x: node.x - (isFixedHorizontal(node) ? 0 : offsetX), y: node.y, width: node.width, height: node.height };
        const border = (properties.strokeWidth ?? 1) * (properties.borderWidthInViewUnits ? pixel : 1);
        return getSelectionGridLineGaps(rect, clip, border, properties.borderEdges);
      });
    },
    dispose: () => lifecycle.dispose(),
  };
}
