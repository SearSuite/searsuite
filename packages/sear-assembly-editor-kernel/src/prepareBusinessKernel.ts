import { createEditorHistory, type EditorHistoryDefinitions } from './EditorHistory';
import { createEditorCollaboration } from './EditorCollaboration';
import { type ScopedCommandBus, QueryRegistry } from '@searsuite/sear-assembly-commands';
import { ConfigEngine } from '@searsuite/sear-assembly-config';
import {
  businessPluginLifecycle,
  registerPluginServices,
  registerPluginContributions,
  EditorLifecycleStack,
  HistoryPlugin,
  CollaborationPlugin,
  registerCollaborationCommitSource,
  type EditorCollaborationChannel,
  PluginManager,
  RuntimeCapabilityRegistry,
  SessionStateRegistry,
  SessionStateRestorePhase,
  createRuntimeCapabilityReader,
  cloneSessionStateValue,
  type RuntimeCapabilityReader,
  type SessionStateSnapshot,
} from '@searsuite/sear-assembly-plugin';
import { Container, Scope } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { SearError } from '@searsuite/sear-foundation-error';
import type { CommandDefinition } from '@searsuite/sear-foundation-common';
import type {
  EditorPlugin,
  EditorPluginRuntime,
  EditorPluginImplementation,
  EditorPluginContext,
} from './EditorPlugin';
import type { PluginStateKernel } from './PluginStateKernel';

/** Public, editor-local read/write channels exposed to hosts. */
export interface BusinessEditor<Bus> {
  /** Dispatch edits in this editor's command scope. */
  readonly commands: Bus;
  /** Read committed projections without acquiring mutation authority. */
  readonly queries: QueryRegistry;
  /** Subscribe to feature-owned changes and read snapshots. */
  readonly observations: ObservationRegistry;
  /** Resolve capabilities made available to host integrations. */
  readonly services: RuntimeCapabilityReader;
  /** Release all editor-owned resources in reverse acquisition order. */
  destroy(): void;
}

/** Platform-neutral dependencies and optional features for a business editor. */
export interface BusinessOptions<Bus, Owner> {
  /** An optional, host-owned channel which may survive editor remounts. */
  readonly collaboration?: EditorCollaborationChannel;
  /** Restore local feature state from a previous mount. */
  readonly sessionState?: SessionStateSnapshot;
  /** Feature constructors selected by the host for this instance. */
  readonly plugins?: readonly EditorPluginImplementation<Owner>[];
  /** Bind platform services before business features resolve. */
  readonly adapters: {
    readonly platform: new (...args: never[]) => Platform;
    registerEnvironment?(container: Container): void;
  };
  /** Receive the public editor after assembly. */
  onCreated?(editor: BusinessEditor<Bus>): void;
}

/** Assembly-only services kept separate from the public editor channels. */
export interface PreparedBusinessKernel<Bus, Runtime, Kernel> {
  /** Public host interface to this business editor. */
  readonly editor: BusinessEditor<Bus>;
  /** Typed capabilities used by feature lifecycle callbacks. */
  readonly runtime: Runtime;
  /** Holds committed plugin state and coordinates atomic edits. */
  readonly kernel: Kernel;
  /** Editor-local defaults and feature settings. */
  readonly config: ConfigEngine;
  /** Restore the session and initialize installed owners. */
  initialize(): void;
  /** Connect the optional channel and start feature owners. */
  start(): void;
  /** Close the write boundaries on state and contribution registries. */
  seal(): void;
  /** Close command registration after optional views contribute commands. */
  sealCommands(): void;
  /** Allow owned resources to detach during disposal. */
  beginTeardown(): void;
}

/** Shared business composition, with lifecycle phases also used by visual assemblies. */
export function prepareBusinessKernel<
  S extends string,
  Bus extends ScopedCommandBus<S>,
  Runtime extends EditorPluginRuntime<Bus>,
  Owner extends EditorPlugin<unknown, Bus, Runtime>,
  Kernel extends PluginStateKernel<Owner>,
>(
  container: Container,
  lifecycle: EditorLifecycleStack,
  options: BusinessOptions<Bus, Owner>,
  definition: {
    family: string;
    Commands: { readonly symbol: symbol; new (platform: Platform): Bus };
    KernelType: { readonly symbol: symbol; new (plugins: PluginManager, commands: Bus, platform: Platform, ownerToken: object): Kernel };
    documentKey: symbol;
    createDocument: () => Owner;
    capture: CommandDefinition<S, void, SessionStateSnapshot>;
    history: EditorHistoryDefinitions<S>;
    extend: (runtime: EditorPluginRuntime<Bus>) => Runtime;
  },
): PreparedBusinessKernel<Bus, Runtime, Kernel> {
  const { family, Commands, KernelType, documentKey, createDocument, capture, extend } = definition;
  container.register(Platform.symbol, options.adapters.platform, Scope.Singleton);
  const platform = container.resolve<Platform>(Platform.symbol);
  const commands = new Commands(platform);
  const queries = new QueryRegistry();
  const observations = new ObservationRegistry(platform);
  const capabilities = new RuntimeCapabilityRegistry(family);
  const config = new ConfigEngine();
  const session = new SessionStateRegistry();
  const plugins = new PluginManager(platform);
  const kernelToken = {};
  const kernel = new KernelType(plugins, commands, platform, kernelToken);
  container.registerBorrowedInstance(PluginManager.symbol, plugins);
  container.registerBorrowedInstance(Commands.symbol, commands);
  container.registerBorrowedInstance(QueryRegistry.symbol, queries);
  container.registerBorrowedInstance(ObservationRegistry.symbol, observations);
  container.registerBorrowedInstance(ConfigEngine.symbol, config);
  container.registerBorrowedInstance(SessionStateRegistry.symbol, session);
  container.registerBorrowedInstance(KernelType.symbol, kernel);
  if (options.collaboration)
    registerCollaborationCommitSource(container, (consume) => kernel.registerPublicationConsumer(consume, kernelToken), 'host');
  registerPluginServices(container, options.collaboration ? [HistoryPlugin, CollaborationPlugin] : [HistoryPlugin], family);
  container.registerFactory(documentKey, createDocument, Scope.Singleton);
  let tearingDown = false;
  const sessionToken = {};
  const assertWrite = () => {
    if (!tearingDown && !commands.isExecuting()) throw new SearError(`${family} registration requires a command.`);
  };
  lifecycle.add(() => commands.destroy());
  lifecycle.add(() => queries.destroy());
  lifecycle.add(() => observations.destroy());
  lifecycle.add(() => capabilities.destroy());
  lifecycle.add(() => session.clear(sessionToken));
  lifecycle.add(() => kernel.destroy(kernelToken));
  options.adapters.registerEnvironment?.(container);
  const implementations = options.plugins ?? [];
  registerPluginServices(container, implementations, family);
  const symbols = [documentKey, ...implementations.map((impl) => impl.symbol)];
  const runtime = extend({
    commands,
    queries,
    observations,
    extensions: capabilities,
    platform,
    session,
    commit: kernel.commit.bind(kernel),
    subscribeOwner: kernel.subscribeOwner.bind(kernel),
  });
  const context: EditorPluginContext<Runtime> = { container, runtime };
  const owners: Owner[] = [];
  const pluginLifecycle = businessPluginLifecycle(lifecycle, context);
  const { adapter: history, consume } = createEditorHistory<S>(
    container.resolve(HistoryPlugin.symbol), plugins, runtime, definition.history, family,
  );
  pluginLifecycle.register(history);
  const collaboration = options.collaboration
    ? createEditorCollaboration<S>(container.resolve(CollaborationPlugin.symbol), options.collaboration, runtime, family)
    : undefined;
  if (collaboration) pluginLifecycle.register(collaboration);
  for (const symbol of symbols) {
    const plugin = container.resolve<Owner>(symbol);
    pluginLifecycle.register(plugin);
    kernel.registerPlugin(plugin);
    owners.push(plugin);
  }
  kernel.closeRegistration(consume);
  for (const plugin of owners) {
    for (const unit of plugin.registerConfig?.() ?? []) config.registerConfig(unit.key, unit.config);
  }
  for (const plugin of owners) plugin.configure?.(context);
  const sessionCommands = {
    registerCommands(bus: Bus): void {
      bus.register(capture, () => session.capture());
    },
  };
  registerPluginContributions([history, ...(collaboration ? [collaboration] : []), ...owners, sessionCommands], runtime);
  const editor: BusinessEditor<Bus> = Object.freeze({
    commands,
    queries,
    observations,
    services: createRuntimeCapabilityReader(capabilities),
    destroy: () => {
      tearingDown = true;
      lifecycle.dispose();
    },
  });
  return {
    editor,
    runtime,
    kernel,
    config,
    initialize(): void {
      session.loadSnapshot(options.sessionState ?? {});
      session.restorePhase(SessionStateRestorePhase.BeforeInitialize);
      session.restorePhase(SessionStateRestorePhase.AfterInitialize);
      session.sealRestoration(sessionToken);
      pluginLifecycle.initialize();
    },
    start(): void {
      pluginLifecycle.start();
    },
    seal(): void {
      kernel.seal(assertWrite, kernelToken);
      queries.enforceWriteBoundary(assertWrite);
      observations.enforceWriteBoundary(
        assertWrite,
        commands.runWithoutMutationAuthority.bind(commands),
        cloneSessionStateValue,
      );
      capabilities.enforceWriteBoundary(assertWrite);
      config.enforceCommandBoundary(commands.isExecuting.bind(commands));
    },
    sealCommands(): void {
      commands.enforceRegistrationBoundary(assertWrite);
    },
    beginTeardown(): void {
      tearingDown = true;
    },
  };
}
