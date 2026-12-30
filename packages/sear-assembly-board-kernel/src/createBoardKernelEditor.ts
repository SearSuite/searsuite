import { assembleKernel } from '@searsuite/sear-assembly-plugin';
import {
  type BusinessOptions,
  type BusinessEditor,
  prepareBusinessKernel,
} from '@searsuite/sear-assembly-editor-kernel';
import {
  BoardNodesPlugin,
  CaptureBoardSessionStateCommand,
  UndoBoardCommand,
  RedoBoardCommand,
  ReadBoardHistoryStatusQuery,
  BoardHistoryStatusObservation,
  type BoardPlugin,
  type BoardPluginRuntime,
} from '@searsuite/sear-assembly-board';
import { type BoardDocumentState, type BoardResourceReader } from '@searsuite/sear-domain-board';
import { BoardCommandBus } from '@searsuite/sear-assembly-commands';
import type { EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { type Container } from '@searsuite/sear-foundation-di';
import { BoardKernel } from './BoardKernel';

export type BoardEditor = BusinessEditor<BoardCommandBus>;
export interface BoardKernelConfiguration extends BusinessOptions<BoardCommandBus, BoardPlugin<unknown>> {
  readonly documentState: BoardDocumentState;
  readonly resourceReader?: BoardResourceReader;
}

/** Shared business composition, with lifecycle phases also used by visual assemblies. */
export function prepareBoardKernel(
  container: Container,
  lifecycle: EditorLifecycleStack,
  options: BoardKernelConfiguration,
) {
  return prepareBusinessKernel<'board', BoardCommandBus, BoardPluginRuntime, BoardPlugin<unknown>, BoardKernel>(
    container,
    lifecycle,
    options,
    {
      family: 'Board',
      Commands: BoardCommandBus,
      KernelType: BoardKernel,
      documentKey: BoardNodesPlugin.symbol,
      createDocument: () => new BoardNodesPlugin(options.documentState),
      capture: CaptureBoardSessionStateCommand,
      history: {
        undo: UndoBoardCommand,
        redo: RedoBoardCommand,
        query: ReadBoardHistoryStatusQuery,
        observation: BoardHistoryStatusObservation,
      },
      extend: (runtime) => ({
        ...runtime,
        ...(options.resourceReader ? { resourceReader: options.resourceReader } : {}),
      }),
    },
  );
}

/** Creates Board business state independently of all rendering and native input. */
export function createBoardKernelEditor(options: BoardKernelConfiguration): BoardEditor {
  return assembleKernel(
    (container, lifecycle) => prepareBoardKernel(container, lifecycle, options),
    options.onCreated,
  );
}
