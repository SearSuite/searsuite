import { BoardNodeCollection } from '@searsuite/sear-domain-board';
import { BoardNodesPlugin, type BoardNodeOperation } from '@searsuite/sear-assembly-board';
import { StateKernel } from '@searsuite/sear-domain-state';
import { SearError } from '@searsuite/sear-foundation-error';
import { type Platform } from '@searsuite/sear-foundation-platform';
import { type BoardCommandBus } from './BoardCommandBus';

/** Atomic publication authority for Board business owners. */
export class BoardKernel {
  public static readonly symbol = Symbol.for('BoardKernel');
  readonly #kernel: StateKernel<BoardNodesPlugin, BoardNodeOperation>;

  public constructor(owner: BoardNodesPlugin, private readonly commands: BoardCommandBus, platform: Platform) {
    const commitToken = {};
    owner.enforceStateWriteBoundary(commitToken);
    this.#kernel = new StateKernel(
      {
        forEachOwner: (_operation, visit) => visit(owner),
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

  public commit(operation: BoardNodeOperation): void {
    if (!this.commands.isExecuting()) throw new SearError('Board mutations require a command.');
    const batch = this.#kernel.begin();
    batch.stage(operation);
    const commit = this.#kernel.commit(batch);
    this.commands.runWithoutMutationAuthority(() => this.#kernel.notify(commit));
  }

  public subscribe(listener: () => void): () => void {
    return this.#kernel.subscribe(listener);
  }
  public destroy(): void {
    this.#kernel.destroy();
  }
}
