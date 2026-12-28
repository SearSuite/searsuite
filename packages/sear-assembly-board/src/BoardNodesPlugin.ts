import { type PluginDocumentStateContribution, PluginKey } from '@searsuite/sear-assembly-plugin';
import { BoardNodeCollection, type BoardDocumentState } from '@searsuite/sear-domain-board';
import {
  OTClone,
  BoardOT,
  BoardTransactionOT,
  BoardTransactionOTRelation,
  isBoardOTOperation,
  type OTOperation,
} from '@searsuite/sear-domain-ot';
import { type Transaction } from '@searsuite/sear-domain-transaction';
import { SearError } from '@searsuite/sear-foundation-error';
import { BoardPlugin, type BoardPluginRuntimeContext } from './BoardPlugin';
import { registerBoardNodeContributions } from './registerBoardNodeContributions';

/** Owns durable spatial records and their versioned transaction algebra. */
export class BoardNodesPlugin extends BoardPlugin<BoardNodeCollection> {
  public static readonly symbol = Symbol.for('BoardNodesPlugin');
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
    registerBoardNodeContributions(this, runtime);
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
