import { SearError } from '@searsuite/sear-foundation-error';
import { ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { registerSheetOwnerContributions } from '../../registerSheetOwnerContributions';
import { registerSheetCommitObservations } from '../../SheetChangesObservation';
import { createSheetKernelLifecycle, createSheetKernelWriteAuthority, bindSheetKernelDispatch } from '../../SheetKernelLifecycle';
import { EditorLifecycleStack, cloneSessionStateValue, type Plugin } from '@searsuite/sear-assembly-plugin';
import { ConfigEngine, type SheetConfig, type EditorDefaultConfigOverrides } from '@searsuite/sear-assembly-config';
import { SheetInteractionStore } from '@searsuite/sear-assembly-plugin';
import { CellTypeCatalog } from '@searsuite/sear-domain-cell';
import { CellCommitStrategyRegistry, SheetCellInputValidationRegistry, SheetCellStyleRegistry, sealCellExtensionWrites } from '@searsuite/sear-domain-cell-types';
import { CSRMatrix, type DimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';
import { type SheetMatrix } from '@searsuite/sear-domain-sheet';
import { type Container } from '@searsuite/sear-foundation-di';
import { CancelCellEditCommand, SheetCellEditorPlugin } from '@searsuite/sear-plugin-cell-editor';
import { SheetCellMergePlugin, type CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import { SheetDataPlugin } from '@searsuite/sear-plugin-sheet-data';
import { registerSheetBaseServices } from '../../registerSheetBaseServices';
import { registerSheetRuntimeServices } from '../../registerSheetRuntimeServices';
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

/** A business owner selected by an embedded Sheet composition, with editor-local dependencies. */
export interface EmbeddedSheetPluginContribution {
  readonly symbol: symbol;
  registerServices?(context: { readonly container: Container }): void;
  create(container: Container): Plugin<unknown>;
}

/** Composes the ordinary Sheet cell data, merge, dimension, selection and editing transaction owners. */
export function createEmbeddedSheetKernel(
  container: Container,
  state: EmbeddedSheetState,
  config: EditorDefaultConfigOverrides<SheetConfig>,
  registerCellTypes: (catalog: CellTypeCatalog, strategies: CellCommitStrategyRegistry) => void,
  contributions: readonly EmbeddedSheetPluginContribution[] = [],
) {
  const base = registerSheetBaseServices(container, {}, config);
  const { dataEngine, configEngine } = base;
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
  for (const contribution of contributions) {
    if (container.hasBinding(contribution.symbol)) throw new SearError('Embedded Sheet owner is already bound.');
    contribution.registerServices?.({ container });
  }
  for (const contribution of contributions) {
    const plugin = contribution.create(container);
    container.registerInstance(contribution.symbol, plugin);
    pluginManager.registerPlugin(plugin);
  }
  registerCellTypes(container.resolve(CellTypeCatalog.symbol), container.resolve(CellCommitStrategyRegistry.symbol));
  const lifecycle = new EditorLifecycleStack();
  const kernelLifecycle = createSheetKernelLifecycle(container, lifecycle);
  const { commands, queries, kernel } = kernelLifecycle;
  const observations = container.resolve<ObservationRegistry>(ObservationRegistry.symbol);
  const styles = container.resolve<SheetCellStyleRegistry>(SheetCellStyleRegistry.symbol);
  lifecycle.add(() => observations.destroy());
  lifecycle.add(() => styles.destroy());
  const interactions = container.resolve<SheetInteractionStore>(SheetInteractionStore.symbol);
  const cellEditor = container.resolve<SheetCellEditorPlugin>(SheetCellEditorPlugin.symbol);
  const plugins = pluginManager.getAllPlugins();
  registerSheetOwnerContributions(container, plugins);
  kernelLifecycle.initialize(() => {
    bindSheetKernelDispatch(container, kernel, interactions);
    registerSheetCommitObservations(kernel, observations);
  });
  kernelLifecycle.start();
  lifecycle.add(() => {
    if (cellEditor.isEditing()) commands.run(CancelCellEditCommand, undefined);
    cellEditor.onEditorDestroy();
  });
  const { assertWrite, beginTeardown } = createSheetKernelWriteAuthority(commands, lifecycle);
  sealSheetPluginTeardownWrites(plugins, assertWrite);
  kernelLifecycle.seal();
  return {
    configEngine,
    dataEngine,
    kernel,
    registerPublicationConsumer: base.registerPublicationConsumer,
    commands,
    queries,
    observations,
    seal(): () => void {
      kernel.sealPublicationRegistration();
      queries.enforceWriteBoundary(assertWrite);
      observations.enforceWriteBoundary(assertWrite, commands.runWithoutMutationAuthority.bind(commands), cloneSessionStateValue);
      sealCellExtensionWrites(styles, assertWrite);
      ConfigEngine.prototype.enforceCommandBoundary.call(configEngine, commands.isExecuting);
      commands.enforceRegistrationBoundary(assertWrite);
      return assertWrite;
    },
    beginTeardown,
    dispose(): void {
      beginTeardown();
      lifecycle.dispose();
    },
  };
}
