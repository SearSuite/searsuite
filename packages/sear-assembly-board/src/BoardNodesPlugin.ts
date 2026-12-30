import { type PluginDocumentStateContribution, PluginKey } from '@searsuite/sear-assembly-plugin';
import type { BoardCommandBus, QueryRegistry } from '@searsuite/sear-assembly-commands';
import type { ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { BoardNodeCollection, type BoardDocumentState } from '@searsuite/sear-domain-board';
import {
  OTClone,
  BoardOT,
  BoardTransactionOT,
  BoardTransactionOTRelation,
  createAddBoardNodeOTOperation,
  createRemoveBoardNodeOTOperation,
  createUpdateBoardNodeOTOperation,
  isBoardOTOperation,
  type OTOperation,
} from '@searsuite/sear-domain-ot';
import { createTransaction, type Transaction } from '@searsuite/sear-domain-transaction';
import { SearError } from '@searsuite/sear-foundation-error';
import { BoardPlugin, type BoardPluginRuntime, type BoardPluginRuntimeContext } from './BoardPlugin';
import {
  AddBoardNodeCommand,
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

/** Owns durable spatial records and their versioned transaction algebra. */
export class BoardNodesPlugin extends BoardPlugin<BoardNodeCollection> {
  public static readonly symbol = Symbol.for('BoardNodesPlugin');
  #runtime!: BoardPluginRuntime;
  public override readonly transactionOT = {
    ownerId: 'board.nodes',
    collaborative: true,
    definition: BoardTransactionOT,
    relations: [BoardTransactionOTRelation],
  };

  public override readonly documentState: PluginDocumentStateContribution<
    BoardNodeCollection,
    { board: BoardDocumentState }
  > = {
    key: 'board.nodes',
    capture: (state) => ({ board: state.snapshot() }),
    codec: {
      key: 'board.nodes',
      serialize: (state) => (state.board === undefined ? undefined : OTClone(state.board)),
      deserialize: (payload) => {
        const nodes = new BoardNodeCollection(payload as BoardDocumentState);
        return { board: nodes.snapshot() };
      },
    },
  };
  public constructor(state: BoardDocumentState) {
    const nodes = new BoardNodeCollection(state);
    nodes.lockMutations();
    super({ key: new PluginKey('BoardNodes'), state: nodes });
  }

  public configure({ runtime }: BoardPluginRuntimeContext): void {
    this.#runtime = runtime;
  }

  public registerCommands(commands: BoardCommandBus): void {
    commands.register(AddBoardNodeCommand, (input) => {
      let id = input.id;
      if (id === undefined) {
        do {
          id = this.#runtime.platform.createId('board-node');
        } while (this.getState().get(id));
      }
      this.#runtime.commit(createTransaction(this.key, [createAddBoardNodeOTOperation({ ...input, id })]));
      return id;
    });
    commands.register(RemoveBoardNodeCommand, (id) => {
      this.#runtime.commit(createTransaction(this.key, [createRemoveBoardNodeOTOperation(this.#requireNode(id))]));
    });
    const updatePlacements = (updates: readonly UpdateBoardNodeInput[]) => {
      const ids = new Set<string>();
      const operations = updates.map(({ id, geometry }) => {
        if (ids.has(id)) throw new SearError('Duplicate Board geometry update.', { id });
        ids.add(id);
        return createUpdateBoardNodeOTOperation(this.#requireNode(id), geometry);
      });
      if (operations.length) this.#runtime.commit(createTransaction(this.key, operations));
    };
    commands.register(UpdateBoardNodeCommand, (update) => updatePlacements([update]));
    commands.register(UpdateBoardNodesCommand, updatePlacements);
  }

  public registerQueries(queries: QueryRegistry): void {
    queries.register(ReadBoardDocumentQuery, () => this.getState().snapshot());
    queries.register(ReadBoardNodeQuery, (id) => this.getState().get(id));
    queries.register(ReadBoardResourceQuery, (id) => {
      const { type, resourceId } = this.#requireNode(id);
      return this.#runtime.resourceReader?.read({ type, resourceId }) ?? null;
    });
  }

  public registerObservations(observations: ObservationRegistry): void {
    this.registerDocumentObservations(observations, this.#runtime, BoardDocumentObservation, BoardChangesObservation,
      () => this.getState().snapshot());
  }

  #requireNode(id: string) {
    const node = this.getState().get(id);
    if (!node) throw new SearError('Unknown Board node.', { id });
    return node;
  }

  public override prepareCommittedState(state: BoardNodeCollection): BoardNodeCollection {
    state.lockMutations();
    return state;
  }

  /** Reduces an owner-targeted transaction against detached prospective state. */
  public apply(nodes: BoardNodeCollection, transaction: Transaction<OTOperation>): BoardNodeCollection | null {
    if (transaction.pluginKey.key !== this.key.key) return null;
    if (!transaction.operations.every(isBoardOTOperation)) throw new SearError('Invalid Board OT operation.');
    if (!transaction.operations.length) return null;
    return BoardOT.apply(nodes, transaction.operations);
  }
}
