import {
  BoardNodesPlugin,
  CaptureBoardSessionStateCommand,
  type BoardPlugin,
  type BoardPluginImplementation,
  type BoardPluginRuntime,
  type BoardPluginRuntimeContext,
} from '@searsuite/sear-assembly-board';
import { type BoardDocumentState, type BoardResourceReader } from '@searsuite/sear-domain-board';
import { BoardCommandBus, QueryRegistry } from '@searsuite/sear-assembly-commands';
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
import { BoardKernel } from './BoardKernel';

export interface BoardEditor {
  readonly commands: BoardCommandBus;
  readonly queries: QueryRegistry;
  readonly observations: ObservationRegistry;
  readonly services: RuntimeCapabilityReader;
  destroy(): void;
}

export interface BoardKernelConfiguration {
  readonly documentState: BoardDocumentState;
  readonly resourceReader?: BoardResourceReader;
  readonly sessionState?: SessionStateSnapshot;
  readonly plugins?: readonly BoardPluginImplementation[];
  readonly adapters: {
    readonly platform: new (...args: never[]) => Platform;
    registerEnvironment?(container: Container): void;
  };
  onCreated?(editor: BoardEditor): void;
}

/** Shared business composition, with lifecycle phases also used by visual assemblies. */
export function prepareBoardKernel(
  container: Container,
  lifecycle: EditorLifecycleStack,
  options: BoardKernelConfiguration,
) {
  container.register(Platform.symbol, options.adapters.platform, Scope.Singleton);
  const platform = container.resolve<Platform>(Platform.symbol);
  const commands = new BoardCommandBus(platform);
  const queries = new QueryRegistry();
  const observations = new ObservationRegistry(platform);
  const capabilities = new RuntimeCapabilityRegistry('Board');
  const config = new ConfigEngine();
  const session = new SessionStateRegistry();
  const plugins = new PluginManager(platform);
  const kernel = new BoardKernel(plugins, commands, platform);
  container.registerBorrowedInstance(PluginManager.symbol, plugins);
  container.registerBorrowedInstance(BoardCommandBus.symbol, commands);
  container.registerBorrowedInstance(QueryRegistry.symbol, queries);
  container.registerBorrowedInstance(ObservationRegistry.symbol, observations);
  container.registerBorrowedInstance(ConfigEngine.symbol, config);
  container.registerBorrowedInstance(SessionStateRegistry.symbol, session);
  container.registerBorrowedInstance(BoardKernel.symbol, kernel);
  container.registerFactory(
    BoardNodesPlugin.symbol,
    () => new BoardNodesPlugin(options.documentState),
    Scope.Singleton,
  );
  let tearingDown = false;
  const sessionToken = {};
  const kernelToken = {};
  const assertWrite = () => {
    if (!tearingDown && !commands.isExecuting()) throw new SearError('Board registration requires a command.');
  };
  lifecycle.add(() => commands.destroy());
  lifecycle.add(() => queries.destroy());
  lifecycle.add(() => observations.destroy());
  lifecycle.add(() => capabilities.destroy());
  lifecycle.add(() => session.clear(sessionToken));
  lifecycle.add(() => kernel.destroy(kernelToken));
  options.adapters.registerEnvironment?.(container);
  const implementations = options.plugins ?? [];
  const symbols = new Set([BoardNodesPlugin.symbol]);
  for (const implementation of implementations) {
    if (symbols.has(implementation.symbol) || container.hasBinding(implementation.symbol))
      throw new SearError('Duplicate Board plugin implementation.', { symbol: String(implementation.symbol) });
    symbols.add(implementation.symbol);
    container.register(implementation.symbol, implementation, Scope.Singleton);
    implementation.registerServices?.({ container });
  }
  const runtime: BoardPluginRuntime = {
    commands,
    queries,
    observations,
    extensions: capabilities,
    platform,
    session,
    ...(options.resourceReader ? { resourceReader: options.resourceReader } : {}),
    commit: kernel.commit.bind(kernel),
    subscribeOwner: kernel.subscribeOwner.bind(kernel),
  };
  const context: BoardPluginRuntimeContext = { container, runtime };
  const owners: BoardPlugin<unknown>[] = [];
  for (const symbol of symbols) {
    const plugin = container.resolve<BoardPlugin<unknown>>(symbol);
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
  commands.register(CaptureBoardSessionStateCommand, () => session.capture());
  const editor: BoardEditor = Object.freeze({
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

/** Creates Board business state independently of all rendering and native input. */
export function createBoardKernelEditor(options: BoardKernelConfiguration): BoardEditor {
  const container = new Container();
  const lifecycle = new EditorLifecycleStack();
  lifecycle.add(() => container.reset());
  try {
    const business = prepareBoardKernel(container, lifecycle, options);
    lifecycle.add(business.beginTeardown);
    business.initialize();
    business.start();
    business.seal();
    options.onCreated?.(business.editor);
    business.sealCommands();
    return business.editor;
  } catch (error) {
    lifecycle.dispose();
    throw error;
  }
}
