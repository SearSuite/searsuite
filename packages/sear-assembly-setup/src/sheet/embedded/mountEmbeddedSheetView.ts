import { SheetSelectionPlugin } from '@searsuite/sear-plugin-selection';
import { SheetCellMergePlugin } from '@searsuite/sear-plugin-cell-merge';
import { registerSheetPluginCommands, registerSheetPluginQueries } from '@searsuite/sear-assembly-commands';
import { type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { EditorLifecycleStack, sealSheetContributionWrites } from '@searsuite/sear-assembly-plugin';
import { createEmbeddedSheetKernel, type EmbeddedSheetState, type EmbeddedSheetCellChange } from '@searsuite/sear-assembly-sheet-kernel';
import { createSheetEmbeddedSearCoreEditor } from '@searsuite/sear-assembly-sheet-doc';
import { CellTypeCatalog, registerBuiltinCellDefinitions } from '@searsuite/sear-domain-cell';
import { RichTextCellCommitStrategy } from '@searsuite/sear-domain-cell-types';
import { RichTextInlineStyleRegistry } from '@searsuite/sear-domain-doc';
import { Container, Scope } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { PositionRect, type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { DataStorage, MapDataStorageFactory } from '@searsuite/sear-foundation-storage';
import {
  CancelCellEditCommand,
  OpenCellEditorCommand,
  SheetCellEditorPlugin,
  type SheetDocumentInputCommandInput,
} from '@searsuite/sear-plugin-cell-editor';
import {
  createBuiltinSheetCellView,
  HandleCellEditorPointerCommand,
  SheetCellEditorView,
  type SheetCellEditorPointerInput,
  type SheetCellEditorViewRuntime,
  SheetCellMergeRender,
  SheetGridRender,
  SheetSelectionView,
  type SheetGridRenderContext,
} from '@searsuite/sear-render';
import { CoordinateTransformer, RenderContext, type CoordinatePoint, type EventWithOffset } from '@searsuite/sear-render-context';
import { CoordinateEngine } from '@searsuite/sear-render-coord';
import { CursorEngine, CursorRegistry } from '@searsuite/sear-render-cursor';
import { ViewExtensionRegistry, type EventWithOffsetAndTarget } from '@searsuite/sear-render-event-engine';
import { PointerCapture } from '@searsuite/sear-render-input';
import { TextShaper } from '@searsuite/sear-render-metrics';
import {
  HitColorRegistry,
  QuadTreeFactory,
  SceneGraph,
  Tree,
  type Node,
  type RenderNodeKey,
} from '@searsuite/sear-render-node';
import {
  SheetCellVisualReaderRegistry,
  SheetNodeFactory,
  SheetRenderCoordinatorManager,
  SheetRendererRegistry,
  type CellProperties,
} from '@searsuite/sear-render-registry';
import { ScrollManager } from '@searsuite/sear-render-scroll';
import { SheetEmbeddedEditor } from '@searsuite/sear-sheet-editor-contract';
import { createDocSheetTableHeaderNodes } from './DocSheetTableHeaders';
import { EmbeddedSheetPointerCapture } from './EmbeddedSheetPointerCapture';
import { EmbeddedSheetCursorEngine } from './EmbeddedSheetCursorEngine';
import { DefaultEmbeddedSheetViews, type EmbeddedSheetViewImplementation } from './EmbeddedSheetViewExtensions';
import { sealSheetViewWrites } from '../sealSheetViewWrites';
import { mountEmbeddedSheetSelection } from './mountEmbeddedSheetSelection';

export interface EmbeddedSheetHost {
  readonly renderContext: RenderContext;
  readonly textShaper: TextShaper;
  readonly platform: Platform;
  readonly requestInteractionRender: () => void;
  readonly cursorEngine?: CursorEngine | undefined;
  readonly pointerCapture?: PointerCapture | undefined;
  readonly viewExtensions?: readonly EmbeddedSheetViewImplementation[] | undefined;
}

/** Mounts the Sheet body and the Doc table headers on the host's paint surface. */
export function mountEmbeddedSheetView(
  host: EmbeddedSheetHost,
  size: { readonly width: number; readonly height: number },
  projection: EmbeddedSheetState,
  headerOffset: Readonly<{ x: number; y: number }>,
) {
  const container = new Container();
  const lifecycle = new EditorLifecycleStack();
  lifecycle.add(() => container.reset());
  try {
    return assembleEmbeddedSheetView(container, lifecycle, host, size, projection, headerOffset);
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
) {
  const surface = new PositionRect(0, 0, size.width, size.height);
  container.registerBorrowedInstance(RenderContext.symbol, host.renderContext);
  container.registerBorrowedInstance(TextShaper.symbol, host.textShaper);
  container.registerBorrowedInstance(Platform.symbol, host.platform);
  const business = createEmbeddedSheetKernel(container, projection, {
    sheetOffsetX: headerOffset.x,
    sheetOffsetY: headerOffset.y,
  }, (catalog, strategies) => {
    // Doc table cells are rich-text documents, even when their text resembles a number or formula.
    registerBuiltinCellDefinitions(catalog);
    const richText = new RichTextCellCommitStrategy();
    strategies.register({ key: richText.key, priority: richText.priority, matches: () => true, commit: richText.commit.bind(richText) });
  });
  lifecycle.add(() => business.dispose());
  const { configEngine, dataEngine, commands, queries } = business;
  container.registerInstance(
    DataStorage.symbol,
    new MapDataStorageFactory<RenderNodeKey, Node<CellProperties>>().create(),
  );
  container.registerInstance(Tree.symbol, new QuadTreeFactory().create(surface, 16));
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
    rowSizes: projection.rowSizes,
    columnSizes: projection.columnSizes,
    offsetX: headerOffset.x,
    offsetY: headerOffset.y,
  };
  const runtime: SheetGridRenderContext = {
    configEngine,
    dataEngine,
    getDataEngine: () => dataEngine,
    renderEngine: { renderCoordinatorManager: coordinator, scrollManager },
  };
  const visuals = new SheetCellVisualReaderRegistry();
  const grid = new SheetGridRender(visuals);
  const merges = new SheetCellMergeRender(visuals);
  let previous: PositionRectProps | undefined;
  let contentDirty = false;
  // The editing view sees the Sheet's intrinsic viewport. The grid's visible slice
  // is independently culled against Doc's viewport while this editor remains stationary.
  const editorViewport = new ScrollManager(size.width, size.height);
  lifecycle.add(() => editorViewport.destroy());
  const coordinates = new CoordinateTransformer(editorViewport, host.renderContext, host.renderContext);
  const editorRuntime: SheetCellEditorViewRuntime & SheetPresentationContext = {
    configEngine,
    dataEngine,
    getDataEngine: () => dataEngine,
    getStage: () => scene,
    renderEngine: { renderContext: host.renderContext, scrollManager: editorViewport, renderCoordinatorManager: coordinator },
    requestRender: () => host.requestInteractionRender(),
  };
  const selectionView = new SheetSelectionView(
    container.resolve(SheetSelectionPlugin.symbol), container.resolve(SheetCellMergePlugin.symbol),
    undefined, undefined, undefined, undefined, undefined, undefined, undefined, commands, queries,
  );
  container.registerInstance(SheetSelectionView.symbol, selectionView);
  lifecycle.add(() => selectionView.destroyView());
  selectionView.registerCommands(commands);
  selectionView.initializeView(editorRuntime);
  for (const { key, config } of selectionView.registerConfig()) configEngine.registerConfig(key, config);
  const cursors = new CursorRegistry(host.platform);
  container.registerInstance(CursorRegistry.symbol, cursors);
  const capture = new EmbeddedSheetPointerCapture(host.pointerCapture);
  container.registerInstance(PointerCapture.symbol, capture);
  lifecycle.add(() => capture.stop());
  const cursor = new EmbeddedSheetCursorEngine(host.cursorEngine);
  container.registerInstance(CursorEngine.symbol, cursor);
  lifecycle.add(() => cursor.unmount());
  container.registerInstance(CoordinateTransformer.symbol, coordinates);
  container.registerInstance(ScrollManager.symbol, editorViewport);
  container.register(CoordinateEngine.symbol, CoordinateEngine, Scope.Singleton);
  const views = new ViewExtensionRegistry<SheetPresentationContext, CellProperties>();
  container.registerInstance(ViewExtensionRegistry.symbol, views);
  lifecycle.add(() => views.destroy());
  views.register(container.resolve<CoordinateEngine>(CoordinateEngine.symbol));
  const implementations = host.viewExtensions ?? DefaultEmbeddedSheetViews;
  for (const implementation of implementations) {
    container.register(implementation.symbol, implementation, Scope.Singleton);
    implementation.registerServices?.({ container });
  }
  for (const implementation of implementations) views.register(container.resolve(implementation.symbol));
  registerSheetPluginCommands(views.getAll(), commands);
  registerSheetPluginQueries(views.getAll(), queries);
  const owner = container.resolve<SheetCellEditorPlugin>(SheetCellEditorPlugin.symbol);
  const editingView = new SheetCellEditorView(owner, {
    platform: host.platform,
    coordinates,
    embeddedEditor: container.resolve<SheetEmbeddedEditor>(SheetEmbeddedEditor.symbol),
    textShaper: host.textShaper,
    cursors,
    commands,
  });
  container.registerInstance(SheetCellEditorView.symbol, editingView);
  lifecycle.add(() => editingView.destroyView());
  editingView.bindCore(editorRuntime);
  editingView.registerCommands(commands);
  let committedCells: EmbeddedSheetCellChange[] | undefined;
  const stopPublications = business.kernel.subscribePublications((publication) => {
    const changes = business.readCellChanges(publication);
    if (changes.length) {
      committedCells?.push(...changes);
      contentDirty = true;
    }
    editingView.onCommit();
    views.forEach((view) => view.onCommit?.(editorRuntime));
    if (!owner.isEditing()) scene.markRemovePluginNode(editingView.key.key, { markDirty: false });
  });
  lifecycle.add(stopPublications);
  lifecycle.add(() => {
    if (owner.isEditing()) commands.run(CancelCellEditCommand, undefined);
  });

  const editing = {
    isEditing: () => owner.isEditing(),
    readAnchor: () => owner.isEditing() ? owner.getState()[0].getPoint(0) : undefined,
    contains(point: { x: number; y: number }): boolean {
      const rect = editingView.getEditRect();
      return !!rect && point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height;
    },
    open(cell: readonly [number, number], pointer?: SheetCellEditorPointerInput): boolean {
      if (!owner.isEditing()) commands.run(OpenCellEditorCommand, { row: cell[0], column: cell[1] });
      if (pointer && owner.isEditing()) commands.run(HandleCellEditorPointerCommand, pointer);
      return owner.isEditing();
    },
    input(input: SheetDocumentInputCommandInput): void {
      editingView.handleDocumentInput(input);
    },
    pointer(input: SheetCellEditorPointerInput): void {
      commands.run(HandleCellEditorPointerCommand, input);
    },
    getCaret: () => editingView.getEditCaret(),
    readSelectedText: () => owner.readSelectedCellEditText(),
    paint(context: RenderContext): void {
      scene.addPluginNode(editingView.key.key, editingView.render(editorRuntime), { markDirty: false });
      for (const node of scene.query(surface)) if (node.properties.isEdit === true) node.drawScene(context);
    },
  };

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
  sealSheetContributionWrites(views, assertWrite);
  sealSheetContributionWrites(cursors, assertWrite);
  sealSheetViewWrites(views, assertWrite);
  selectionView.enforceRuntimeWriteBoundary(assertWrite);

  const headersKey = 'DocSheetTableHeaders';
  function prepareContent(rect: PositionRectProps): void {
    if (!contentDirty && previous && previous.x === rect.x && previous.y === rect.y &&
      previous.width === rect.width && previous.height === rect.height) return;
    scrollManager.resize(rect.width, rect.height);
    scrollManager.setPosition(rect.x, rect.y);
    if (contentDirty) {
      scene.markRemovePluginNode(grid.key.key, { markDirty: false });
      scene.markRemovePluginNode(merges.key.key, { markDirty: false });
    }
    scene.updateViewportNodes(grid.key.key, grid.render(runtime, headerOffset, scene.getPluginNodes(grid.key.key)));
    if (!previous || contentDirty) {
      scene.addPluginNode(merges.key.key, merges.render(runtime, headerOffset), { markDirty: false });
    }
    scene.addPluginNode(headersKey, createDocSheetTableHeaderNodes(geometry, rect, scrollManager), { markDirty: false });
    contentDirty = false;
    previous = rect;
  }

  function contains(rect: PositionRectProps, point: CoordinatePoint): boolean {
    return point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height;
  }

  function hit(point: CoordinatePoint): Node<CellProperties> | null {
    if (!contains(surface, point)) return null;
    if (!previous || contentDirty || !contains(previous, point)) prepareContent({ ...point, width: 1, height: 1 });
    return scene.query(new PositionRect(point.x, point.y, 1, 1)).reverse().find(
      (node) => node.properties.type !== undefined && !node.properties.skipHit && contains(node.positionRect, point),
    ) ?? null;
  }

  let lastPointer: EventWithOffsetAndTarget<CellProperties> | undefined;
  const selection = mountEmbeddedSheetSelection(selectionView, editorRuntime, queries, (point, clamp) => {
    const local = clamp
      ? {
          x: Math.max(headerOffset.x, Math.min(surface.width - 1, point.x)),
          y: Math.max(headerOffset.y, Math.min(surface.height - 1, point.y)),
        }
      : point;
    const view = coordinates.worldToView(local);
    return { origin: { ...lastPointer?.origin, offsetX: view.x, offsetY: view.y }, target: hit(local) } as EventWithOffsetAndTarget<CellProperties>;
  }, headerOffset);

  function leavePointer(): void {
    if (!lastPointer) return;
    const event = { ...lastPointer, target: null };
    lastPointer = undefined;
    try {
      views.dispatchInput('mouseLeave', editorRuntime, event);
    } finally {
      cursor.deactivate();
    }
  }
  lifecycle.add(leavePointer);
  lifecycle.add(() => business.beginTeardown());
  function renderingViews() {
    return views.getAll().filter((view) => typeof view.render === 'function');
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


  return {
    selection,
    editing,
    /** Translates a host pointer event and dispatches it to registered Sheet views. */
    dispatchPointer(
      name: string,
      point: CoordinatePoint,
      origin: Omit<EventWithOffset, 'offsetX' | 'offsetY'>,
      mapHostViewToWorld: (view: CoordinatePoint) => CoordinatePoint | undefined,
    ): boolean {
      capture.bindCoordinates((hostView) => {
        const localWorld = mapHostViewToWorld(hostView);
        return localWorld && coordinates.worldToView(localWorld);
      });
      const view = coordinates.worldToView(point);
      const event = { origin: { ...origin, offsetX: view.x, offsetY: view.y }, target: hit(point) };
      const entered = !lastPointer;
      lastPointer = event;
      if (entered) {
        cursor.activate();
        if (!views.dispatchInput('mouseEnter', editorRuntime, event)) return false;
      }
      return views.dispatchInput(name, editorRuntime, event);
    },
    leavePointer,
    get hasViewRendering() { return renderingViews().length > 0; },
    /** Paints additional view contributions over the content scene. */
    paintViews(context: RenderContext): void {
      const contributions = renderingViews();
      if (!contributions.length) return;
      const keys = new Set<RenderNodeKey>();
      for (const view of contributions) {
        scene.addPluginNode(view.key.key, view.render?.(editorRuntime, headerOffset) ?? [], { markDirty: false });
        for (const node of scene.getPluginNodes(view.key.key)) keys.add(node.nodeKey);
      }
      for (const node of scene.query(surface)) if (isViewNode(node, keys)) node.drawScene(context);
    },
    runCommand: commands.run.bind(commands) as typeof commands.run,
    captureCellChanges(run: () => void): EmbeddedSheetCellChange[] {
      const changes: EmbeddedSheetCellChange[] = [];
      committedCells = changes;
      try {
        run();
        return changes;
      } finally {
        committedCells = undefined;
      }
    },
    paint(context: RenderContext, visible: PositionRectProps): void {
      const rect = new PositionRect(visible.x, visible.y, visible.width, visible.height);
      prepareContent(rect);
      const overlayKeys = new Set(renderingViews().flatMap((view) => scene.getPluginNodes(view.key.key).map((node) => node.nodeKey)));
      for (const node of scene.query(rect)) {
        if (node.properties.isEdit !== true && (!overlayKeys.size || !isViewNode(node, overlayKeys))) node.drawScene(context);
      }
    },
    dispose: () => lifecycle.dispose(),
  };
}
