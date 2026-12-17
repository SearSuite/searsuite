import {
  registerSheetPluginCommands,
  registerSheetPluginQueries,
  SheetCommandBus,
  SheetCommandEffectRegistry,
  SheetQueryRegistry,
} from '@searsuite/sear-assembly-commands';
import { ConfigEngine, type SheetConfig, type EditorDefaultConfigOverrides } from '@searsuite/sear-assembly-config';
import { SearContractViolationError, SheetInteractionStore } from '@searsuite/sear-assembly-plugin';
import { CellTypeCatalog } from '@searsuite/sear-domain-cell';
import { CellCommitStrategyRegistry, SheetCellInputValidationRegistry } from '@searsuite/sear-domain-cell-types';
import { CSRMatrix, type DimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';
import { type SheetMatrix } from '@searsuite/sear-domain-sheet';
import { type Container } from '@searsuite/sear-foundation-di';
import { CancelCellEditCommand, SheetCellEditorPlugin } from '@searsuite/sear-plugin-cell-editor';
import { SheetCellMergePlugin, type CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import { SheetDataPlugin } from '@searsuite/sear-plugin-sheet-data';
import { registerSheetBaseServices } from '../../registerSheetBaseServices';
import { registerSheetRuntimeServices } from '../../registerSheetRuntimeServices';
import { SheetKernel } from '../../SheetKernel';
import { registerSheetPostFormulaFeatures } from '../postFormulaInteraction/registerSheetPostFormulaFeatures';
import { registerSheetCellEditingFeatures } from './registerSheetEditingFeatures';
import { sealSheetPluginTeardownWrites } from '../../sealSheetPluginTeardownWrites';

/** The detached Sheet content and its dimensions, supplied by the parent editor. */
export interface EmbeddedSheetState {
  readonly sheetMatrix: SheetMatrix;
  readonly cellMergeMatrix: CellMergeMatrix;
  readonly rowSizes: DimensionsCSRMatrix;
  readonly columnSizes: DimensionsCSRMatrix;
}

/** Composes the ordinary Sheet cell data, merge, dimension, selection and editing transaction owners. */
export function createEmbeddedSheetKernel(
  container: Container,
  state: EmbeddedSheetState,
  config: EditorDefaultConfigOverrides<SheetConfig>,
  registerCellTypes: (catalog: CellTypeCatalog, strategies: CellCommitStrategyRegistry) => void,
) {
  const { dataEngine, configEngine } = registerSheetBaseServices(container, {}, config);
  const { pluginManager } = registerSheetRuntimeServices(container, {});
  const sheetData = new SheetDataPlugin({ sheetData: state.sheetMatrix });
  container.registerInstance(SheetDataPlugin.symbol, sheetData);
  pluginManager.registerPlugin(sheetData);
  const merges = new SheetCellMergePlugin({ cellMerges: state.cellMergeMatrix }, {
    target: SheetDataPlugin.pluginKey,
    readCell: (row, column) => sheetData.getState().sheetData.getItem(row, column),
  });
  container.registerInstance(SheetCellMergePlugin.symbol, merges);
  pluginManager.registerPlugin(merges);
  container.registerInstance(SheetCellInputValidationRegistry.symbol, new SheetCellInputValidationRegistry());
  registerSheetCellEditingFeatures(container, pluginManager);
  registerSheetPostFormulaFeatures(container, pluginManager, {
    rowSizes: state.rowSizes,
    columnSizes: state.columnSizes,
    rowHiddenOriginalSizes: new CSRMatrix(undefined, [1, state.rowSizes.shape[1]]),
    columnHiddenOriginalSizes: new CSRMatrix(undefined, [1, state.columnSizes.shape[1]]),
  });
  registerCellTypes(container.resolve(CellTypeCatalog.symbol), container.resolve(CellCommitStrategyRegistry.symbol));
  const commands = container.resolve<SheetCommandBus>(SheetCommandBus.symbol);
  const queries = container.resolve<SheetQueryRegistry>(SheetQueryRegistry.symbol);
  const interactions = container.resolve<SheetInteractionStore>(SheetInteractionStore.symbol);
  const kernel = container.resolve<SheetKernel>(SheetKernel.symbol);
  const cellEditor = container.resolve<SheetCellEditorPlugin>(SheetCellEditorPlugin.symbol);
  const plugins = pluginManager.getAllPlugins();
  registerSheetPluginCommands(plugins, commands);
  registerSheetPluginQueries(plugins, queries);
  const effects = container.resolve<SheetCommandEffectRegistry>(SheetCommandEffectRegistry.symbol);
  commands.bind({ executePipeline: (pipeline) => kernel.executePipeline(pipeline), applyEffect: effects.dispatch.bind(effects) });
  kernel.enforceCommandBoundary(commands.isExecuting);
  interactions.enforceCommandBoundary(commands.isExecuting, commands.runWithoutMutationAuthority);
  kernel.initialize();
  kernel.start();
  let disposed = false;
  let tearingDown = false;
  const teardownToken = {};
  const assertWrite = (): void => {
    if (!tearingDown && !commands.isExecuting())
      throw new SearContractViolationError('Sheet extensions must change through editor.commands.run(...).');
  };
  sealSheetPluginTeardownWrites(plugins, assertWrite);
  kernel.enforceTeardownBoundary(teardownToken);
  return {
    configEngine,
    dataEngine,
    kernel,
    commands,
    queries,
    readCells: () => sheetData.getState().sheetData,
    seal(): void {
      queries.enforceWriteBoundary(assertWrite);
      ConfigEngine.prototype.enforceCommandBoundary.call(configEngine, commands.isExecuting);
      commands.enforceRegistrationBoundary(assertWrite);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      tearingDown = true;
      if (cellEditor.isEditing()) commands.run(CancelCellEditCommand, undefined);
      cellEditor.onEditorDestroy();
      effects.destroy();
      commands.destroy();
      queries.destroy();
      kernel.destroy(teardownToken);
    },
  };
}
