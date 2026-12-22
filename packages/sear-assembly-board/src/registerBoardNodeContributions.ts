import { type CommandDefinition } from '@searsuite/sear-foundation-common';
import { type QueryRegistry } from '@searsuite/sear-assembly-commands';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { type Platform } from '@searsuite/sear-foundation-platform';
import { type BoardResourceReader } from '@searsuite/sear-domain-board';
import {
  BoardTransactionOT,
  type BoardOTOperation,
  createAddBoardNodeOTOperation,
  createRemoveBoardNodeOTOperation,
  createUpdateBoardNodeOTOperation,
} from '@searsuite/sear-domain-ot';
import {
  createTransaction,
  TRANSACTION_ORIGIN_META_KEY,
  TransactionOrigin,
  type Transaction,
} from '@searsuite/sear-domain-transaction';
import { SearError } from '@searsuite/sear-foundation-error';
import {
  AddBoardNodeCommand,
  ApplyBoardOperationsCommand,
  BoardDocumentObservation,
  ReadBoardDocumentQuery,
  ReadBoardNodeQuery,
  ReadBoardResourceQuery,
  RemoveBoardNodeCommand,
  UpdateBoardNodeCommand,
} from './BoardCommands';
import { type BoardNodesPlugin } from './BoardNodesPlugin';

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
  commit(transaction: Transaction<BoardOTOperation>): void;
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
    host.commit(createTransaction(nodes.key, [createAddBoardNodeOTOperation({ ...input, id })]));
    return id;
  });
  commands.register(RemoveBoardNodeCommand, (id) => {
    const node = nodes.getState().get(id);
    if (!node) throw new SearError('Unknown Board node.', { id });
    host.commit(createTransaction(nodes.key, [createRemoveBoardNodeOTOperation(node)]));
  });
  commands.register(UpdateBoardNodeCommand, ({ id, geometry }) => {
    const node = nodes.getState().get(id);
    if (!node) throw new SearError('Unknown Board node.', { id });
    host.commit(createTransaction(nodes.key, [createUpdateBoardNodeOTOperation(node, geometry)]));
  });
  commands.register(ApplyBoardOperationsCommand, (operations) => {
    host.commit(
      createTransaction(nodes.key, BoardTransactionOT.decode(operations), {
        [TRANSACTION_ORIGIN_META_KEY]: TransactionOrigin.Remote,
      }),
    );
  });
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
