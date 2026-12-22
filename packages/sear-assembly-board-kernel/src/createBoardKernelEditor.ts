import {
  BoardChangesObservation,
  BoardNodesPlugin,
  registerBoardNodeContributions,
} from '@searsuite/sear-assembly-board';
import { type BoardDocumentState, type BoardResourceReader } from '@searsuite/sear-domain-board';
import { QueryRegistry } from '@searsuite/sear-assembly-commands';
import {
  EditorLifecycleStack,
  PluginManager,
  RuntimeCapabilityRegistry,
  createRuntimeCapabilityReader,
  type RuntimeCapabilityReader,
} from '@searsuite/sear-assembly-plugin';
import { Container, Scope } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { SearError } from '@searsuite/sear-foundation-error';
import { BoardCommandBus } from './BoardCommandBus';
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
  readonly adapters: { readonly platform: new (...args: never[]) => Platform };
}

/** Shared business composition; the visual assembly adds its own commands before sealing. */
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
  const nodes = new BoardNodesPlugin(options.documentState);
  const plugins = new PluginManager(platform);
  plugins.registerPlugin(nodes);
  const pluginToken = {};
  plugins.enforceWriteBoundary(pluginToken);
  nodes.sealRuntimeMetadata();
  nodes.sealRuntimeMethods();
  const kernel = new BoardKernel(nodes, commands, platform);
  container.registerBorrowedInstance(PluginManager.symbol, plugins);
  container.registerBorrowedInstance(BoardCommandBus.symbol, commands);
  container.registerBorrowedInstance(BoardKernel.symbol, kernel);
  container.registerBorrowedInstance(BoardNodesPlugin.symbol, nodes);
  let tearingDown = false;
  const assertWrite = () => {
    if (!tearingDown && !commands.isExecuting()) throw new SearError('Board registration requires a command.');
  };
  lifecycle.add(() => commands.destroy());
  lifecycle.add(() => queries.destroy());
  lifecycle.add(() => observations.destroy());
  lifecycle.add(() => plugins.clearPlugins(pluginToken));
  lifecycle.add(() => kernel.destroy());
  lifecycle.add(() => {
    tearingDown = true;
  });
  registerBoardNodeContributions(nodes, {
    commands,
    queries,
    observations,
    platform,
    ...(options.resourceReader ? { resourceReader: options.resourceReader } : {}),
    commit: kernel.commit.bind(kernel),
    subscribe: kernel.subscribe.bind(kernel),
  });
  observations.register(BoardChangesObservation, { subscribe: kernel.subscribeChanges.bind(kernel) });
  const editor: BoardEditor = Object.freeze({
    commands,
    queries,
    observations,
    services: createRuntimeCapabilityReader(capabilities),
    destroy: () => lifecycle.dispose(),
  });
  return {
    editor,
    platform,
    seal(): void {
      commands.enforceRegistrationBoundary(assertWrite);
      queries.enforceWriteBoundary(assertWrite);
      observations.enforceWriteBoundary(assertWrite, commands.runWithoutMutationAuthority.bind(commands));
      capabilities.enforceWriteBoundary(assertWrite);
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
    business.seal();
    return business.editor;
  } catch (error) {
    lifecycle.dispose();
    throw error;
  }
}
