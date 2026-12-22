import { type CommandDefinition } from '@searsuite/sear-foundation-common';
import { type QueryRegistry } from '@searsuite/sear-assembly-commands';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { type Platform } from '@searsuite/sear-foundation-platform';
import { type BoardResourceReader } from '@searsuite/sear-domain-board';
import { SearError } from '@searsuite/sear-foundation-error';
import {
  AddBoardNodeCommand,
  BoardDocumentObservation,
  ReadBoardDocumentQuery,
  ReadBoardNodeQuery,
  ReadBoardResourceQuery,
  RemoveBoardNodeCommand,
  UpdateBoardNodeCommand,
} from './BoardCommands';
import { BoardNodeOperationType, type BoardNodeOperation, type BoardNodesPlugin } from './BoardNodesPlugin';

/** Board business contributions receive only the neutral command and transaction authority they require. */
interface BoardNodeContributionHost {
  readonly commands: {
    register<Input, Result>(
      command: CommandDefinition<'board', Input, Result>,
      handler: (input: Input) => Result,
    ): () => void;
  };
  readonly queries: QueryRegistry;
  readonly observations: ObservationRegistry;
  readonly platform: Platform;
  readonly resourceReader?: BoardResourceReader;
  commit(operation: BoardNodeOperation): void;
  subscribe(listener: () => void): () => void;
}

/** Installs the nodes owner's semantic commands and committed read contracts. */
export function registerBoardNodeContributions(nodes: BoardNodesPlugin, host: BoardNodeContributionHost): void {
  const { commands, queries, observations, platform } = host;
  commands.register(AddBoardNodeCommand, (input) => {
    let id = input.id;
    if (id === undefined) {
      do {
        id = platform.createId('board-node');
      } while (nodes.getState().get(id));
    }
    host.commit({ type: BoardNodeOperationType.Add, node: { ...input, id } });
    return id;
  });
  commands.register(RemoveBoardNodeCommand, (id) => host.commit({ type: BoardNodeOperationType.Remove, id }));
  commands.register(UpdateBoardNodeCommand, (input) => host.commit({ type: BoardNodeOperationType.Update, input }));
  queries.register(ReadBoardDocumentQuery, () => nodes.getState().snapshot());
  queries.register(ReadBoardNodeQuery, (id) => nodes.getState().get(id));
  queries.register(ReadBoardResourceQuery, (id) => {
    const node = nodes.getState().get(id);
    if (!node) throw new SearError('Unknown Board node.', { id });
    return host.resourceReader?.read({ type: node.type, resourceId: node.resourceId }) ?? null;
  });
  observations.register(BoardDocumentObservation, {
    getSnapshot: () => nodes.getState().snapshot(),
    subscribe: (listener) => host.subscribe(() => listener(nodes.getState().snapshot())),
  });
}
