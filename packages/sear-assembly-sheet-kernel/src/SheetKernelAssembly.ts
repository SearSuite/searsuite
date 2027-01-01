import { createSheetKernelLifecycle } from './SheetKernelLifecycle';
import { SheetCommandBus, SheetRuntimeCapability, type SheetEditor, SheetPlugin, type SheetPluginRuntimeContext, type SheetPluginSetupContext } from '@searsuite/sear-assembly-commands';
import {
  businessPluginLifecycle,
  registerCollaborationCommitSource,
  registerPluginServices,
  EditorLifecycleStack,
  SessionStateRestorePhase,
  createRuntimeCapabilityReader,
} from '@searsuite/sear-assembly-plugin';
import { cloneSheetDocumentStateForCommit } from '@searsuite/sear-assembly-sheet-state';
import { SheetCellStyleRegistry } from '@searsuite/sear-domain-cell-types';
import {
  FormulaDateSystem,
  IFormulaDateSystemProvider,
  IFormulaExternalServiceProvider,
  IFunctionRegistry,
} from '@searsuite/sear-domain-formula-engine';
import { FormulaExternalServiceRegistry } from '@searsuite/sear-domain-formula-engine-ts';
import { Container, Scope } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { RecalcScheduler } from '@searsuite/sear-plugin-formula';
import { createSheetPluginSetupRuntime } from './createSheetPluginSetupRuntime';
import { registerDefaultSheetFeatures } from './registerDefaultSheetFeatures';
import { registerSheetStateServices, registerSheetFormulaAdapters } from './registerSheetBaseServices';
import { registerSheetRuntimeServices } from './registerSheetRuntimeServices';
import { sealSheetKernelRuntime } from './sealSheetKernelRuntime';
import { SheetKernel } from './SheetKernel';
import { type SheetKernelConfiguration } from './SheetKernelContracts';
import { bindSheetKernelCommands, registerSheetKernelContributions } from './SheetKernelContributions';

/** Prepares one business runtime shared by Headless and visual Sheet hosts. */
export function prepareSheetKernel(
  container: Container,
  lifecycle: EditorLifecycleStack,
  options: SheetKernelConfiguration,
) {
  const { adapters } = options;
  const base = registerSheetStateServices(container, adapters, {
    ...(options.devicePixelRatio === undefined ? {} : { devicePixelRatio: options.devicePixelRatio }),
    ...(options.cellFontSize === undefined ? {} : { sheetCellFontSize: options.cellFontSize }),
    ...(options.cellFontFamily === undefined ? {} : { sheetCellFontFamily: options.cellFontFamily }),
  });
  registerCollaborationCommitSource(container, base.registerPublicationConsumer, 'editor');
  adapters.registerEnvironment?.(container);
  options.registerSheetServices?.(container);
  registerSheetFormulaAdapters(container, adapters);
  if (!container.hasBinding(IFormulaDateSystemProvider.symbol))
    container.registerInstance(IFormulaDateSystemProvider.symbol, { getDateSystem: () => FormulaDateSystem.Excel1900 });
  if (!container.hasBinding(IFunctionRegistry.symbol)) {
    const createRegistry = adapters.createFunctionRegistry;
    if (createRegistry) container.registerFactory(IFunctionRegistry.symbol, createRegistry.bind(adapters), Scope.Singleton);
  }
  registerPluginServices(container, options.plugins ?? [], 'Sheet');
  const { pluginManager } = registerSheetRuntimeServices(container, adapters),
    ownsExternalServices = !container.hasBinding(IFormulaExternalServiceProvider.symbol);
  registerDefaultSheetFeatures(container, pluginManager, adapters, cloneSheetDocumentStateForCommit(options.sheetState));
  if (ownsExternalServices) {
    const services = container.resolve<IFormulaExternalServiceProvider>(IFormulaExternalServiceProvider.symbol),
      token = {};
    FormulaExternalServiceRegistry.prototype.enforceTeardownBoundary.call(services, token);
    lifecycle.add(() => services.destroy(token));
  }
  const runtime = createSheetPluginSetupRuntime({ container, ...base, pluginManager });
  const setupContext: SheetPluginSetupContext = { container, runtime };
  const sessionToken = {}, schedulerToken = {};
  lifecycle.add(() => runtime.session.clear(sessionToken));
  lifecycle.add(() => runtime.extensions.destroy());
  const kernelLifecycle = createSheetKernelLifecycle(container, lifecycle, {
    afterCommands() {
      const scheduler = container.resolve<RecalcScheduler>(RecalcScheduler.symbol);
      scheduler.bindTeardownToken(schedulerToken);
      lifecycle.add(() => scheduler.dispose(schedulerToken));
    },
    afterQueries() {
      lifecycle.add(() => runtime.observations.destroy());
      lifecycle.add(() => container.resolve<SheetCellStyleRegistry>(SheetCellStyleRegistry.symbol).destroy());
    },
  });
  const { kernel, commands } = kernelLifecycle;
  const context: SheetPluginRuntimeContext = { container, runtime: { ...runtime, commands } };
  const pluginLifecycle = businessPluginLifecycle(lifecycle, context);
  for (const plugin of pluginManager.getAllPlugins())
    pluginLifecycle.register(plugin as SheetPlugin<unknown>, plugin instanceof SheetPlugin);
  const customPlugins = (options.plugins ?? []).map((implementation) => {
    const plugin = container.resolve<SheetPlugin<unknown>>(implementation.symbol);
    pluginLifecycle.register(plugin);
    pluginManager.registerPlugin(plugin);
    return plugin;
  });
  for (const plugin of customPlugins) plugin.configure?.(setupContext);
  registerSheetKernelContributions(container, runtime, options);
  let destroyed = false;
  const editor: SheetEditor = {
    commands,
    queries: runtime.queries,
    observations: runtime.observations,
    services: createRuntimeCapabilityReader(runtime.extensions, [
      SheetRuntimeCapability.Plugins,
      SheetRuntimeCapability.Data,
      SheetRuntimeCapability.Session,
      SheetRuntimeCapability.Interaction,
    ]),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      lifecycle.dispose();
    },
  };
  let assertWrite: (() => void) | undefined;
  return {
    ...base,
    kernel,
    runtime,
    editor,
    initialize(attachPresentation?: () => void): void {
      kernelLifecycle.initialize(() => {
        runtime.session.restorePhase(SessionStateRestorePhase.BeforeInitialize);
        bindSheetKernelCommands(container, kernel, runtime);
      }, () => {
        attachPresentation?.();
        runtime.session.restorePhase(SessionStateRestorePhase.AfterInitialize);
        runtime.session.sealRestoration(sessionToken);
        pluginLifecycle.initialize();
      });
    },
    start(): void {
      pluginLifecycle.start();
    },
    seal(): () => void {
      if (!assertWrite) {
        kernelLifecycle.seal();
        kernel.sealPublicationRegistration();
        assertWrite = sealSheetKernelRuntime(container, runtime, lifecycle);
      }
      return assertWrite;
    },
    sealCommands(): void {
      if (!assertWrite) throw new SearError('Seal the Sheet runtime before command registration.');
      SheetCommandBus.prototype.enforceRegistrationBoundary.call(commands, assertWrite);
    },
  };
}
