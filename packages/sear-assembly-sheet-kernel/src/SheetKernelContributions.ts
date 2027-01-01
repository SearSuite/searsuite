import { registerSheetOwnerContributions } from './registerSheetOwnerContributions';
import { bindSheetKernelDispatch } from './SheetKernelLifecycle';
import { IFormulaSourceProvider } from '@searsuite/sear-domain-formula-engine';
import { type Container } from '@searsuite/sear-foundation-di';
import { ConfigEngine } from '@searsuite/sear-assembly-config';
import {
  SheetCellInputValidationRegistry,
  SheetDisplayedValueChanges,
} from '@searsuite/sear-domain-cell-types';
import { registerPluginContributions, Pipeline, SheetStructureMoveRegistry } from '@searsuite/sear-assembly-plugin';
import { readSheetRowVisibility } from '@searsuite/sear-domain-sheet';
import { ClearSelectedContentsCommand, ReconcileSelectionVisibilityCommand } from '@searsuite/sear-plugin-selection';
import { RedoSheetCommand, UndoSheetCommand } from '@searsuite/sear-plugin-history';
import { ClearRangeContentsCommand, CommandExecutionPhase, SheetCommandBus, SheetRuntimeCapability, type SheetPluginSetupRuntime } from '@searsuite/sear-assembly-commands';
import { registerDefaultSheetStructureCommands } from './SheetStructureCommands';
import { registerDefaultSheetRangeCommands } from './SheetRangeCommands';
import { registerSheetConfigCommands } from './SheetConfigCommands';
import { registerSheetInputValidationCommands } from './SheetInputValidationCommands';
import { registerSheetDisplayedValueCommands } from '@searsuite/sear-assembly-commands';
import { registerSheetStateSnapshotCommands } from './SheetStateSnapshotCommands';
import { registerSheetSessionStateCommands } from './SheetSessionStateCommands';
import { type SheetKernelConfiguration } from './SheetKernelContracts';
import { SheetKernel } from './SheetKernel';
import { registerSheetCommitObservations } from './SheetChangesObservation';
import { DefaultSheetClipboardDataSource, PreviewSheetClipboardCutCommand, PreviewSheetClipboardPasteCommand } from './DefaultSheetClipboardDataSource';
import { SheetClipboardCodecSymbol, SheetClipboardDataSourceSymbol, type SheetClipboardCodec } from '@searsuite/sear-plugin-clipboard';
import { SheetClipboardWorkbookBridgeSymbol, type SheetClipboardWorkbookBridge } from './SheetClipboardWorkbookBridge';

/** Registers business contributions and default state commands through one shared assembly path. */
export function registerSheetKernelContributions(
  container: Container,
  runtime: SheetPluginSetupRuntime,
  options: Pick<SheetKernelConfiguration, 'sessionState'>,
): void {
  const plugins = runtime.plugins.getAllPlugins(),
    commands = container.resolve<SheetCommandBus>(SheetCommandBus.symbol);
  runtime.session.loadSnapshot(options.sessionState ?? {});
  registerSheetOwnerContributions(container, plugins);
  const structure = container.resolve<SheetStructureMoveRegistry>(SheetStructureMoveRegistry.symbol);
  const config = container.resolve<ConfigEngine>(ConfigEngine.symbol);
  registerPluginContributions(plugins, { session: runtime.session, extensions: runtime.extensions });
  const validation = container.resolve<SheetCellInputValidationRegistry>(SheetCellInputValidationRegistry.symbol);
  registerDefaultSheetStructureCommands(commands, runtime.data, structure);
  registerDefaultSheetRangeCommands(commands, runtime.data, validation);
  // Clearing and history replay can hide the current row without a navigation command.
  const checkVisibility = new Set([
    ClearRangeContentsCommand.id, ClearSelectedContentsCommand.id, UndoSheetCommand.id, RedoSheetCommand.id,
  ]);
  commands.subscribe(event => {
    if (event.phase === CommandExecutionPhase.Completed && checkVisibility.has(event.id) &&
        readSheetRowVisibility(runtime.data)?.active && commands.has(ReconcileSelectionVisibilityCommand)) {
      commands.run(ReconcileSelectionVisibilityCommand, undefined);
    }
  });
  registerSheetConfigCommands(commands, config);
  registerSheetInputValidationCommands(commands, validation);
  registerSheetDisplayedValueCommands(
    commands,
    container.resolve<SheetDisplayedValueChanges>(SheetDisplayedValueChanges.symbol),
  );
  registerSheetStateSnapshotCommands(commands, runtime.plugins, container.resolve<IFormulaSourceProvider>(IFormulaSourceProvider.symbol));
  registerSheetSessionStateCommands(commands, runtime.session);
}

/** Connects commands and observations directly to the transactional kernel. */
export function bindSheetKernelCommands(
  container: Container,
  kernel: SheetKernel,
  runtime: SheetPluginSetupRuntime,
): void {
  const commands = container.resolve<SheetCommandBus>(SheetCommandBus.symbol);
  runtime.extensions.register(SheetRuntimeCapability.Commands, commands);
  bindSheetKernelDispatch(container, kernel, runtime.interaction.store);
  registerSheetCommitObservations(kernel, runtime.observations);
  const clipboard = container.resolve<DefaultSheetClipboardDataSource>(SheetClipboardDataSourceSymbol);
  const bridge = container.hasBinding(SheetClipboardWorkbookBridgeSymbol)
    ? container.resolve<SheetClipboardWorkbookBridge>(SheetClipboardWorkbookBridgeSymbol) : null;
  clipboard.bindPreviewRuntime(kernel, runtime.plugins, bridge);
  if (bridge) {
    commands.register(PreviewSheetClipboardCutCommand, (range) => ({
      id: PreviewSheetClipboardCutCommand.id,
      execute: () => ({ pipeline: new Pipeline(PreviewSheetClipboardCutCommand.id), ...clipboard.previewCut(range) }),
    }));
    const codec = container.resolve<SheetClipboardCodec>(SheetClipboardCodecSymbol);
    commands.register(PreviewSheetClipboardPasteCommand, (input) => ({
      id: PreviewSheetClipboardPasteCommand.id,
      execute: () => ({ pipeline: new Pipeline(PreviewSheetClipboardPasteCommand.id), ...clipboard.previewPaste(input, codec) }),
    }));
  }
}
