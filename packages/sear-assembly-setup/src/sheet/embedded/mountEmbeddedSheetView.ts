import { ConfigEngine, defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { createEmbeddedSheetSelection } from '@searsuite/sear-assembly-sheet-kernel';
import { createSheetEmbeddedSearCoreEditor } from '@searsuite/sear-assembly-sheet-doc';
import { CellTypeCatalog, registerBuiltinCellDefinitions } from '@searsuite/sear-domain-cell';
import { type DimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';
import {
  SheetColumnSizesFieldKey,
  SheetDataEngine,
  SheetDataFieldNamespace,
  SheetDataMatrixFieldKey,
  SheetRowSizesFieldKey,
  type SheetMatrix,
} from '@searsuite/sear-domain-sheet';
import { Container } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { PositionRect, type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { DataStorage, MapDataStorageFactory } from '@searsuite/sear-foundation-storage';
import { SheetCellMergeFieldKey, type CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import {
  createBuiltinSheetCellView,
  SheetCellMergeRender,
  SheetGridRender,
  type SheetGridRenderContext,
} from '@searsuite/sear-render';
import { RenderContext } from '@searsuite/sear-render-context';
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
import { mountEmbeddedSheetCellEditor } from './mountEmbeddedSheetCellEditor';
import { mountEmbeddedSheetSelection } from './mountEmbeddedSheetSelection';

export interface EmbeddedSheetHost {
  readonly renderContext: RenderContext;
  readonly textShaper: TextShaper;
  readonly platform: Platform;
  readonly isCommandExecuting?: () => boolean;
}

interface EmbeddedSheetData {
  readonly sheetMatrix: SheetMatrix;
  readonly cellMergeMatrix: CellMergeMatrix;
  readonly rowSizes: DimensionsCSRMatrix;
  readonly columnSizes: DimensionsCSRMatrix;
}

const projectionKey = new PluginKey('EmbeddedSheetProjection');

/** Mounts the Sheet body and the Doc table headers on the host's paint surface. */
export function mountEmbeddedSheetView(
  host: EmbeddedSheetHost,
  size: { readonly width: number; readonly height: number },
  projection: EmbeddedSheetData,
  headerOffset: Readonly<{ x: number; y: number }>,
) {
  const container = new Container();
  const configEngine = new ConfigEngine({
    ...defaultSheetConfig,
    sheetOffsetX: headerOffset.x,
    sheetOffsetY: headerOffset.y,
  });
  const surface = new PositionRect(0, 0, size.width, size.height);
  container.registerInstance(ConfigEngine.symbol, configEngine);
  container.registerBorrowedInstance(RenderContext.symbol, host.renderContext);
  container.registerBorrowedInstance(TextShaper.symbol, host.textShaper);
  container.registerBorrowedInstance(Platform.symbol, host.platform);
  container.registerInstance(
    DataStorage.symbol,
    new MapDataStorageFactory<RenderNodeKey, Node<CellProperties>>().create(),
  );
  container.registerInstance(Tree.symbol, new QuadTreeFactory().create(surface, 16));
  container.registerInstance(HitColorRegistry.symbol, new HitColorRegistry());
  const cellEditor = createSheetEmbeddedSearCoreEditor({
    plugins: [],
    viewExtensions: [],
    createTextShaper: () => host.textShaper,
    embeddedDocConfig: {
      fontSize: defaultSheetConfig.sheetCellFontSize,
      fontFamily: defaultSheetConfig.sheetCellFontFamily,
    },
  });
  container.registerInstance(SheetEmbeddedEditor.symbol, cellEditor);
  const scene = new SceneGraph<CellProperties>(container);
  const coordinator = new SheetRenderCoordinatorManager(
    new SheetNodeFactory(),
    new SheetRendererRegistry<CellProperties>(),
    { getFormulaResult: () => undefined },
    host.platform,
  );
  CellTypeCatalog.install(container);
  const types = container.resolve<CellTypeCatalog>(CellTypeCatalog.symbol);
  registerBuiltinCellDefinitions(types);
  const cellView = createBuiltinSheetCellView(coordinator, types);
  const scrollManager = new ScrollManager(0, 0);
  const dataEngine = createEmbeddedSheetDataEngine(projection);
  const geometry = {
    rowSizes: projection.rowSizes,
    columnSizes: projection.columnSizes,
    offsetX: headerOffset.x,
    offsetY: headerOffset.y,
  };
  const selection = mountEmbeddedSheetSelection(
    geometry,
    projection.cellMergeMatrix,
    () => createEmbeddedSheetSelection(dataEngine, configEngine, projection.cellMergeMatrix, host.platform),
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
  let disposed = false;
  let contentDirty = false;
  let editDamage: PositionRectProps | undefined;
  const editing = mountEmbeddedSheetCellEditor(
    container.resolve<SheetEmbeddedEditor>(SheetEmbeddedEditor.symbol),
    host.renderContext,
    geometry,
    projection.sheetMatrix,
    projection.cellMergeMatrix,
    (rect) => {
      contentDirty = true;
      editDamage = rect;
    },
    host.isCommandExecuting,
  );

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    try {
      scene.dispose();
    } finally {
      selection.dispose();
      cellView.destroyView?.();
      container.reset();
    }
  }

  try {
    cellEditor.initialize({
      renderContext: host.renderContext,
      ...(host.isCommandExecuting ? { isCommandExecuting: host.isCommandExecuting } : {}),
      geometry: { cellRect: surface, toLocalPoint: (point) => point, toSheetPoint: (point) => point },
      documentAccessor: { read: () => [], commit: () => {} },
    });
    cellView.initializeView?.(runtime);
    for (const { key, config } of [...grid.registerConfig(), ...merges.registerConfig()]) {
      configEngine.registerConfig(key, config);
    }
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    selection,
    editing,
    finishEdit(commit: boolean): PositionRectProps | undefined {
      editDamage = undefined;
      editing.finish(commit);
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
      for (const node of scene.query(rect)) node.drawScene(context);
      paintDocSheetTableHeaders(context, geometry, rect, scrollManager);
    },
    dispose,
  };
}

function createEmbeddedSheetDataEngine(data: EmbeddedSheetData): SheetDataEngine {
  const dataEngine = new SheetDataEngine();
  dataEngine.registerDataType<EmbeddedSheetData>(projectionKey, data, {
    dataView: [
      { viewKey: SheetDataFieldNamespace, fieldKey: SheetDataMatrixFieldKey, select: (state) => state.sheetMatrix },
      { viewKey: SheetDataFieldNamespace, fieldKey: SheetCellMergeFieldKey, select: (state) => state.cellMergeMatrix },
      { viewKey: SheetDataFieldNamespace, fieldKey: SheetRowSizesFieldKey, select: (state) => state.rowSizes },
      { viewKey: SheetDataFieldNamespace, fieldKey: SheetColumnSizesFieldKey, select: (state) => state.columnSizes },
    ],
  });
  return dataEngine;
}
