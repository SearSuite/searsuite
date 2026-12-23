import { DocCommandBus, DocCommandEffectRegistry, DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { ConfigEngine, type DocConfig, type EditorDefaultConfigOverrides } from '@searsuite/sear-assembly-config';
import {
  DocEditingStatePlugin,
  DocRuntimeCapability,
  DocRuntimeExtensionRegistry,
  type DocPlugin,
  type DocPluginImplementation,
  type DocPluginRuntime,
  type DocPluginRuntimeContext,
} from '@searsuite/sear-assembly-doc';
import {
  EditorLifecycleStack,
  PluginManager,
  SessionStateRegistry,
  SessionStateRestorePhase,
  cloneSessionStateValue,
  createRuntimeCapabilityReader,
  sealSheetContributionWrites,
} from '@searsuite/sear-assembly-plugin';
import { DocNodeRegistry } from '@searsuite/sear-domain-doc';
import { Scope, type Container } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform } from '@searsuite/sear-foundation-platform';
import { ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { createDocPluginSetupRuntime } from './createDocPluginSetupRuntime';
import { DefaultDocFeaturePlugins } from './DefaultDocFeaturePlugins';
import { DocDocumentSessionCoordinator } from './DocDocumentSessionCoordinator';
import { DocKernel } from './DocKernel';
import { type DocEditor, type DocKernelConfiguration } from './DocKernelContracts';
import { registerDocKernelContributions } from './DocKernelContributions';
import { registerDocKernelServices } from './registerDocKernelServices';
import { sealDocPluginTeardownWrites } from './sealDocPluginTeardownWrites';

/** Assembly-owned lifecycle shared by document hosts without exposing a service locator to callers. */
export interface DocKernelAssembly {
  readonly kernel: DocKernel;
  readonly registerPublicationConsumer: (listener: Parameters<DocKernel['registerPublicationConsumer']>[0]) => () => void;
  readonly runtime: DocPluginRuntime;
  readonly editor: DocEditor;
  initialize(): void;
  start(): void;
  seal(): void;
  sealCommands(): void;
  beginTeardown(): void;
}

/** Composes the single document business runtime before optional presentation is attached. */
export function prepareDocKernel(
  container: Container,
  lifecycle: EditorLifecycleStack,
  options: DocKernelConfiguration,
  configOverrides?: EditorDefaultConfigOverrides<DocConfig>,
): DocKernelAssembly {
  const { registerPublicationConsumer } = registerDocKernelServices(container, options.adapters, configOverrides);
  options.adapters.registerEnvironment?.(container);
  const implementations: DocPluginImplementation<DocPlugin<unknown>>[] = [
    ...(options.defaultPlugins === false ? [] : options.defaultPlugins ?? DefaultDocFeaturePlugins),
    ...(options.plugins ?? []),
  ];
  for (const implementation of implementations) {
    container.register(implementation.symbol, implementation, Scope.Singleton);
    implementation.registerServices?.({ container });
  }
  const platform = container.resolve<Platform>(Platform.symbol),
    manager = container.resolve<PluginManager>(PluginManager.symbol),
    input = container.resolve<DocEditingStatePlugin>(DocEditingStatePlugin.symbol),
    kernel = container.resolve<DocKernel>(DocKernel.symbol),
    commands = container.resolve<DocCommandBus>(DocCommandBus.symbol),
    queries = container.resolve<DocQueryRegistry>(DocQueryRegistry.symbol),
    effects = container.resolve<DocCommandEffectRegistry>(DocCommandEffectRegistry.symbol),
    observations = container.resolve<ObservationRegistry>(ObservationRegistry.symbol),
    session = container.resolve<SessionStateRegistry>(SessionStateRegistry.symbol),
    extensions = container.resolve<DocRuntimeExtensionRegistry>(DocRuntimeExtensionRegistry.symbol),
    document = container.resolve<DocDocumentSessionCoordinator>(DocDocumentSessionCoordinator.symbol),
    config = container.resolve<ConfigEngine>(ConfigEngine.symbol);
  kernel.registerPlugin(input);
  const plugins = implementations.map((implementation) => container.resolve<DocPlugin<unknown>>(implementation.symbol));
  for (const plugin of plugins) kernel.registerPlugin(plugin);
  const setupRuntime = createDocPluginSetupRuntime(container);
  const runtime: DocPluginRuntime = { ...setupRuntime, commands };
  const context: DocPluginRuntimeContext = { container, runtime };
  const ownerToken = {},
    sessionToken = {};
  let tearingDown = false,
    initialized = false,
    started = false,
    sealed = false,
    destroyed = false;
  lifecycle.add(() => extensions.destroy());
  lifecycle.add(() => kernel.destroy(ownerToken));
  lifecycle.add(() => commands.destroy());
  lifecycle.add(() => queries.destroy());
  lifecycle.add(() => effects.destroy());
  lifecycle.add(() => observations.destroy());
  lifecycle.add(() => session.clear(sessionToken));
  lifecycle.add(() => {
    for (const plugin of [...plugins].reverse()) plugin.onEditorDestroy?.(context);
  });
  registerDocKernelContributions({ container, lifecycle, runtime, plugins });
  commands.bind({
    executePipeline: (pipeline) => kernel.executePipeline(pipeline),
    applyEffect: (effect) => effects.dispatch(effect),
  });
  extensions.register(DocRuntimeCapability.Commands, commands);
  kernel.enforceCommandBoundary(
    commands.isExecuting.bind(commands),
    commands.runWithoutMutationAuthority.bind(commands),
  );
  lifecycle.add(() => {
    tearingDown = true;
  });
  const assertWrite = (): void => {
    if (!tearingDown && !commands.isExecuting())
      throw new SearError('Doc business services must change through editor.commands.run(...).');
  };
  const editor: DocEditor = {
    commands,
    queries,
    observations,
    services: createRuntimeCapabilityReader(extensions, [
      DocRuntimeCapability.Plugins,
      DocRuntimeCapability.Document,
      DocRuntimeCapability.Session,
      DocRuntimeCapability.InlineStyles,
      DocRuntimeCapability.LineBoxes,
      DocRuntimeCapability.BlockFlows,
    ]),
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      tearingDown = true;
      lifecycle.dispose();
    },
  };
  return {
    kernel,
    registerPublicationConsumer,
    runtime,
    editor,
    beginTeardown(): void {
      tearingDown = true;
    },
    sealCommands(): void {
      DocCommandBus.prototype.enforceRegistrationBoundary.call(commands, assertWrite);
    },
    initialize(): void {
      if (initialized) return;
      initialized = true;
      document.loadDocument(options.documentState.document);
      session.loadSnapshot(options.sessionState ?? {});
      session.restorePhase(SessionStateRestorePhase.BeforeInitialize);
      kernel.initialize();
      session.restorePhase(SessionStateRestorePhase.AfterInitialize);
      session.sealRestoration(sessionToken);
      input.sealSessionRestoration();
      for (const plugin of plugins) plugin.initialize?.(context);
    },
    start(): void {
      if (started) return;
      started = true;
      for (const plugin of plugins) plugin.start?.(context);
    },
    seal(): void {
      if (sealed) return;
      sealed = true;
      kernel.enforceTeardownBoundary(ownerToken);
      kernel.sealPublicationRegistration();
      sealDocPluginTeardownWrites(plugins, assertWrite);
      DocNodeRegistry.prototype.enforceWriteBoundary.call(runtime.document.nodes, assertWrite);
      runtime.document.input.selectionRegistry.enforceWriteBoundary(assertWrite);
      runtime.document.inlineStyles.enforceWriteBoundary(assertWrite);
      runtime.document.lineBoxes.enforceWriteBoundary(assertWrite);
      runtime.document.blockFlows.enforceWriteBoundary(assertWrite);
      queries.enforceWriteBoundary(assertWrite);
      observations.enforceWriteBoundary(
        assertWrite,
        commands.runWithoutMutationAuthority.bind(commands),
        cloneSessionStateValue,
      );
      extensions.enforceWriteBoundary(assertWrite);
      sealSheetContributionWrites(effects, assertWrite);
      config.enforceCommandBoundary(commands.isExecuting.bind(commands));
    },
  };
}
