import { attachEditorCollaboration, type EditorCollaborationChannel } from './EditorCollaboration';
import { type ScopedCommandBus, QueryRegistry } from '@searsuite/sear-assembly-commands';
import { ConfigEngine } from '@searsuite/sear-assembly-config';
import {
  EditorLifecycleStack,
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
  readonly commands: Bus;
  readonly queries: QueryRegistry;
  readonly observations: ObservationRegistry;
  readonly services: RuntimeCapabilityReader;
  destroy(): void;
}

export interface BusinessOptions<Bus, Owner> {
  /** An optional, host-owned channel which may survive editor remounts. */
  readonly collaboration?: EditorCollaborationChannel;
  readonly sessionState?: SessionStateSnapshot;
  readonly plugins?: readonly EditorPluginImplementation<Owner>[];
  readonly adapters: {
    readonly platform: new (...args: never[]) => Platform;
    registerEnvironment?(container: Container): void;
  };
  onCreated?(editor: BusinessEditor<Bus>): void;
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
    KernelType: { readonly symbol: symbol; new (plugins: PluginManager, commands: Bus, platform: Platform): Kernel };
    documentKey: symbol;
    createDocument: () => Owner;
    capture: CommandDefinition<S, void, SessionStateSnapshot>;
    extend: (runtime: EditorPluginRuntime<Bus>) => Runtime;
  },
) {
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
  const kernel = new KernelType(plugins, commands, platform);
  container.registerBorrowedInstance(PluginManager.symbol, plugins);
  container.registerBorrowedInstance(Commands.symbol, commands);
  container.registerBorrowedInstance(QueryRegistry.symbol, queries);
  container.registerBorrowedInstance(ObservationRegistry.symbol, observations);
  container.registerBorrowedInstance(ConfigEngine.symbol, config);
  container.registerBorrowedInstance(SessionStateRegistry.symbol, session);
  container.registerBorrowedInstance(KernelType.symbol, kernel);
  container.registerFactory(documentKey, createDocument, Scope.Singleton);
  let tearingDown = false;
  const sessionToken = {};
  const kernelToken = {};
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
  const symbols = new Set([documentKey]);
  for (const implementation of implementations) {
    if (symbols.has(implementation.symbol) || container.hasBinding(implementation.symbol))
      throw new SearError(`Duplicate ${family} plugin implementation.`, { symbol: String(implementation.symbol) });
    symbols.add(implementation.symbol);
    container.register(implementation.symbol, implementation, Scope.Singleton);
    implementation.registerServices?.({ container });
  }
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
  for (const symbol of symbols) {
    const plugin = container.resolve<Owner>(symbol);
    lifecycle.add(() => plugin.onEditorDestroy?.(context));
    kernel.registerPlugin(plugin);
    owners.push(plugin);
  }
  kernel.closeRegistration();
  for (const plugin of owners) {
    for (const unit of plugin.registerConfig?.() ?? []) config.registerConfig(unit.key, unit.config);
    plugin.configure?.(context);
    plugin.registerCommands?.(commands);
    plugin.registerQueries?.(queries);
    plugin.registerObservations?.(observations);
    plugin.registerSessionState?.(session);
    plugin.registerCapabilities?.(capabilities);
  }
  commands.register(capture, () => session.capture());
  const attach = options.collaboration
    ? attachEditorCollaboration<S>(options.collaboration, plugins, kernel, commands, lifecycle, family)
    : undefined;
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
      for (const plugin of owners) plugin.initialize?.(context);
    },
    start(): void {
      attach?.();
      for (const plugin of owners) plugin.start?.(context);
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

/** Creates editor business state independently of all rendering and native input. */
export function createBusinessEditor<Bus>(
  prepare: (
    container: Container,
    lifecycle: EditorLifecycleStack,
  ) => {
    editor: BusinessEditor<Bus>;
    beginTeardown(): void;
    initialize(): void;
    start(): void;
    seal(): void;
    sealCommands(): void;
  },
  onCreated?: (editor: BusinessEditor<Bus>) => void,
): BusinessEditor<Bus> {
  const container = new Container();
  const lifecycle = new EditorLifecycleStack();
  lifecycle.add(() => container.reset());
  try {
    const business = prepare(container, lifecycle);
    lifecycle.add(business.beginTeardown);
    business.initialize();
    business.start();
    business.seal();
    onCreated?.(business.editor);
    business.sealCommands();
    return business.editor;
  } catch (error) {
    lifecycle.dispose();
    throw error;
  }
}
