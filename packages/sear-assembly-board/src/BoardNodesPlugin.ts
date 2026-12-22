import { Plugin, PluginKey } from '@searsuite/sear-assembly-plugin';
import { BoardNodeCollection, type BoardDocumentState } from '@searsuite/sear-domain-board';
import { BoardOT, BoardTransactionOT, BoardTransactionOTRelation, isBoardOTOperation } from '@searsuite/sear-domain-ot';
import { type Transaction } from '@searsuite/sear-domain-transaction';
import { SearError } from '@searsuite/sear-foundation-error';

/** Owns durable spatial records and their versioned transaction algebra. */
export class BoardNodesPlugin extends Plugin<BoardNodeCollection> {
  public static readonly symbol = Symbol.for('BoardNodesPlugin');
  public override readonly transactionOT = {
    ownerId: 'board.nodes',
    definition: BoardTransactionOT,
    relations: [BoardTransactionOTRelation],
  };

  public constructor(state: BoardDocumentState) {
    const nodes = new BoardNodeCollection(state);
    nodes.lockMutations();
    super({ key: new PluginKey('BoardNodes'), state: nodes });
  }

  public registerState() {
    return { key: this.key, state: this.getState() };
  }

  /** Reduces an owner-targeted transaction against detached prospective state. */
  public apply(nodes: BoardNodeCollection, transaction: Transaction): BoardNodeCollection | null {
    if (transaction.pluginKey.key !== this.key.key) return null;
    if (!transaction.operations.every(isBoardOTOperation)) throw new SearError('Invalid Board OT operation.');
    if (!transaction.operations.length) return null;
    return BoardOT.apply(nodes, transaction.operations);
  }
}
