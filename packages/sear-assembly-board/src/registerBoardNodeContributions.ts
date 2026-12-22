import {
  BoardTransactionOT,
  type BoardOTOperation,
  createAddBoardNodeOTOperation,
  createRemoveBoardNodeOTOperation,
  createUpdateBoardNodeOTOperation,
} from '@searsuite/sear-domain-ot';
import { createTransaction, TRANSACTION_ORIGIN_META_KEY, TransactionOrigin } from '@searsuite/sear-domain-transaction';
import { SearError } from '@searsuite/sear-foundation-error';
import {
  AddBoardNodeCommand,
  ApplyBoardOperationsCommand,
  BoardChangesObservation,
  BoardDocumentObservation,
  ReadBoardDocumentQuery,
  ReadBoardNodeQuery,
  ReadBoardResourceQuery,
  RemoveBoardNodeCommand,
  UpdateBoardNodeCommand,
  UpdateBoardNodesCommand,
  type UpdateBoardNodeInput,
} from './BoardCommands';
import { type BoardNodesPlugin } from './BoardNodesPlugin';
import { type BoardPluginRuntime } from './BoardPlugin';

/** Installs the nodes owner's semantic commands and committed read contracts. */
export function registerBoardNodeContributions(nodes: BoardNodesPlugin, host: BoardPluginRuntime): void {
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
  function updatePlacements(updates: readonly UpdateBoardNodeInput[]): void {
    const ids = new Set<string>();
    const operations = updates.map(({ id, geometry }) => {
      if (ids.has(id)) throw new SearError('Duplicate Board geometry update.', { id });
      ids.add(id);
      const node = nodes.getState().get(id);
      if (!node) throw new SearError('Unknown Board node.', { id });
      return createUpdateBoardNodeOTOperation(node, geometry);
    });
    if (operations.length) host.commit(createTransaction(nodes.key, operations));
  }
  commands.register(UpdateBoardNodeCommand, (update) => updatePlacements([update]));
  commands.register(UpdateBoardNodesCommand, updatePlacements);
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
    subscribe: (listener) => host.subscribeOwner(nodes.key, () => listener(nodes.getState().snapshot())),
  });
  observations.register(BoardChangesObservation, {
    subscribe: (listener) =>
      host.subscribeOwner(nodes.key, ({ revision, transactions }) => {
        for (const transaction of transactions) {
          if (transaction.pluginKey.key !== nodes.key.key) continue;
          listener({
            revision,
            origin: transaction.getMeta<TransactionOrigin>(TRANSACTION_ORIGIN_META_KEY) ?? TransactionOrigin.Local,
            operations: transaction.operations as BoardOTOperation[],
          });
        }
      }),
  });
}
