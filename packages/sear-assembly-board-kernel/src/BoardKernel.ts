import { BoardNodeCollection } from '@searsuite/sear-domain-board';
import { BoardNodesPlugin, type BoardChangesEvent } from '@searsuite/sear-assembly-board';
import { OTClone, type BoardOTOperation } from '@searsuite/sear-domain-ot';
import { TRANSACTION_ORIGIN_META_KEY, TransactionOrigin, type Transaction } from '@searsuite/sear-domain-transaction';
import { StateKernel } from '@searsuite/sear-domain-state';
import { SearError } from '@searsuite/sear-foundation-error';
import { type Platform } from '@searsuite/sear-foundation-platform';
import { type BoardCommandBus } from './BoardCommandBus';

/** Atomic publication authority for Board business owners. */
export class BoardKernel {
  public static readonly symbol = Symbol.for('BoardKernel');
  readonly #kernel: StateKernel<BoardNodesPlugin, Transaction<BoardOTOperation>>;

  public constructor(owner: BoardNodesPlugin, private readonly commands: BoardCommandBus, platform: Platform) {
    const commitToken = {};
    owner.enforceStateWriteBoundary(commitToken);
    this.#kernel = new StateKernel(
      {
        forEachOwner: (transaction, visit) => {
          if (transaction.pluginKey.key === owner.key.key) visit(owner);
        },
        read: (plugin) => plugin.getState(),
        clone: (state) => new BoardNodeCollection((state as BoardNodeCollection).snapshot()),
        apply: (plugin, state, operation) => plugin.apply(state as BoardNodeCollection, operation),
        prepare: (_plugin, state) => {
          const nodes = state as BoardNodeCollection;
          nodes.lockMutations();
          return nodes;
        },
        publish: (states) => {
          for (const [plugin, state] of states) plugin.setState(state as BoardNodeCollection, commitToken);
        },
      },
      (error) => platform.warn('Board commit listener failed.', error),
    );
  }

  public commit(transaction: Transaction<BoardOTOperation>): void {
    if (!this.commands.isExecuting()) throw new SearError('Board mutations require a command.');
    const batch = this.#kernel.begin();
    if (!batch.stage(transaction)) return;
    const commit = this.#kernel.commit(batch);
    this.commands.runWithoutMutationAuthority(() => this.#kernel.notify(commit));
  }

  public subscribe(listener: () => void): () => void {
    return this.#kernel.subscribe(listener);
  }
  /** Observes only successfully published, detached OT operation batches. */
  public subscribeChanges(listener: (event: BoardChangesEvent) => void): () => void {
    return this.#kernel.subscribe(({ changes, revision }) => {
      for (const transactions of changes.values()) {
        for (const transaction of transactions) {
          listener({
            revision,
            origin: transaction.getMeta<TransactionOrigin>(TRANSACTION_ORIGIN_META_KEY) ?? TransactionOrigin.Local,
            operations: OTClone(transaction.operations),
          });
        }
      }
    });
  }
  public destroy(): void {
    this.#kernel.destroy();
  }
}
