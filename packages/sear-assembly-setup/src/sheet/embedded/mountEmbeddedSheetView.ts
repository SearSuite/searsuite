import { defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { createEmbeddedSheetKernel, type EmbeddedSheetState } from '@searsuite/sear-assembly-sheet-kernel';
import { createSheetEmbeddedSearCoreEditor } from '@searsuite/sear-assembly-sheet-doc';
import { CellTypeCatalog, registerBuiltinCellDefinitions } from '@searsuite/sear-domain-cell';
import { RichTextCellCommitStrategy } from '@searsuite/sear-domain-cell-types';
import { RichTextInlineStyleRegistry } from '@searsuite/sear-domain-doc';
import { type SheetMatrix } from '@searsuite/sear-domain-sheet';
import { Container } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { PositionRect, type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { DataStorage, MapDataStorageFactory } from '@searsuite/sear-foundation-storage';
import {
  CancelCellEditCommand,
  CommitCellEditCommand,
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
  type SheetGridRenderContext,
} from '@searsuite/sear-render';
import { CoordinateTransformer, RenderContext } from '@searsuite/sear-render-context';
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
import { paintDocSheetTableHeaders } from './DocSheetTableHeaders';
import { mountEmbeddedSheetSelection } from './mountEmbeddedSheetSelection';

export interface EmbeddedSheetHost {
  readonly renderContext: RenderContext;
  readonly textShaper: TextShaper;
  readonly platform: Platform;
  readonly requestInteractionRender: () => void;
}

/** Mounts the Sheet body and the Doc table headers on the host's paint surface. */
export function mountEmbeddedSheetView(
  host: EmbeddedSheetHost,
  size: { readonly width: number; readonly height: number },
  projection: EmbeddedSheetState,
  headerOffset: Readonly<{ x: number; y: number }>,
  onCellsCommitted: (cells: SheetMatrix) => void,
) {
  const container = new Container();
  const lifecycle = new EditorLifecycleStack();
  lifecycle.add(() => container.reset());
  try {
    return assembleEmbeddedSheetView(container, lifecycle, host, size, projection, headerOffset, onCellsCommitted);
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
  onCellsCommitted: (cells: SheetMatrix) => void,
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
  const selection = mountEmbeddedSheetSelection(
    geometry,
    projection.cellMergeMatrix,
    commands,
    queries,
  );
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
  let editDamage: PositionRectProps | undefined;
  // The editing view sees the Sheet's intrinsic viewport. The grid's visible slice
  // is independently culled against Doc's viewport while this editor remains stationary.
  const editorViewport = new ScrollManager(size.width, size.height);
  lifecycle.add(() => editorViewport.destroy());
  const editorRuntime: SheetCellEditorViewRuntime = {
    configEngine,
    getDataEngine: () => dataEngine,
    renderEngine: { renderContext: host.renderContext, scrollManager: editorViewport, renderCoordinatorManager: coordinator },
    requestRender: () => host.requestInteractionRender(),
  };
  const owner = container.resolve<SheetCellEditorPlugin>(SheetCellEditorPlugin.symbol);
  const editingView = new SheetCellEditorView(owner, {
    platform: host.platform,
    coordinates: new CoordinateTransformer(editorViewport, host.renderContext, host.renderContext),
    embeddedEditor: container.resolve<SheetEmbeddedEditor>(SheetEmbeddedEditor.symbol),
    textShaper: host.textShaper,
    commands,
  });
  container.registerInstance(SheetCellEditorView.symbol, editingView);
  lifecycle.add(() => editingView.destroyView());
  editingView.bindCore(editorRuntime);
  editingView.registerCommands(commands);
  let cells = business.readCells();
  const stopPublications = business.kernel.subscribePublications(() => {
    editingView.onCommit();
    const next = business.readCells();
    if (next !== cells) {
      cells = next;
      contentDirty = true;
      editDamage = surface;
      onCellsCommitted(next);
    }
    if (!owner.isEditing()) scene.markRemovePluginNode(editingView.key.key, { markDirty: false });
  });
  lifecycle.add(stopPublications);
  lifecycle.add(() => {
    if (owner.isEditing()) commands.run(CancelCellEditCommand, undefined);
  });

  const editing = {
    isEditing: () => owner.isEditing(),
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
  business.seal();

  return {
    selection,
    editing,
    finishEdit(commit: boolean): PositionRectProps | undefined {
      editDamage = undefined;
      if (owner.isEditing()) {
        if (commit) commands.run(CommitCellEditCommand, undefined);
        else commands.run(CancelCellEditCommand, undefined);
      }
      return editDamage;
    },
    paint(context: RenderContext, visible: PositionRectProps): void {
      const rect = new PositionRect(visible.x, visible.y, visible.width, visible.height);
      if (
        contentDirty ||
        !previous ||
        previous.x !== rect.x ||
        previous.y !== rect.y ||
        previous.width !== rect.width ||
        previous.height !== rect.height
      ) {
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
        contentDirty = false;
        previous = rect;
      }
      for (const node of scene.query(rect)) if (node.properties.isEdit !== true) node.drawScene(context);
      paintDocSheetTableHeaders(context, geometry, rect, scrollManager);
    },
    dispose: () => lifecycle.dispose(),
  };
}
