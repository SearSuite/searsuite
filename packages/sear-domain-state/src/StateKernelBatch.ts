import { SearError } from '@searsuite/sear-foundation-error';
import { type StateKernelAdapter, type StateKernelCommit } from './StateKernelContracts';

/** Prospective owner states isolated from committed data until the entire batch succeeds. */
export class StateKernelBatch<Owner, Transaction> {
  readonly #adapter: StateKernelAdapter<Owner, Transaction>;
  readonly #revision: number;
  readonly #states = new Map<Owner, unknown>();
  readonly #reads = new Map<Owner, unknown>();
  readonly #changes = new Map<Owner, Transaction[]>();
  readonly #transactions: Transaction[] = [];
  #closed = false;

  /** Batches are created by StateKernel.begin(). */
  constructor(adapter: StateKernelAdapter<Owner, Transaction>, revision: number) {
    this.#adapter = adapter;
    this.#revision = revision;
  }

  /** Reads prospective state for projection planning, falling back to the current owner. */
  read(owner: Owner): unknown {
    if (this.#states.has(owner)) return this.#states.get(owner);
    const state = this.#adapter.read(owner);
    if (!this.#reads.has(owner)) this.#reads.set(owner, state);
    return state;
  }

  /** Stage all interested projections. Only the designated owner can accept a targeted edit for replay. */
  stage(transaction: Transaction, target?: Owner): boolean {
    if (this.#closed) throw new SearError('State batch is closed.');
    let changed = false;
    let accepted = false;
    try {
      this.#adapter.forEachOwner(transaction, (owner) => {
        const previous = this.#states.has(owner) ? this.#states.get(owner) : this.#adapter.clone(this.read(owner));
        const next = this.#adapter.apply(owner, previous, transaction);
        if (next === null) return;
        this.#states.set(owner, next);
        const transactions = this.#changes.get(owner) ?? [];
        transactions.push(transaction);
        this.#changes.set(owner, transactions);
        changed = true;
        if (target === undefined || target === owner) accepted = true;
      });
    } catch (error) {
      this.#closed = true;
      throw error;
    }
    if (accepted) this.#transactions.push(transaction);
    return changed;
  }

  /** Projection changes still publish even when the targeted reducer declined the edit. */
  get hasChanges(): boolean {
    return this.#states.size > 0;
  }

  /** Returns detached staged states for non-publishing validation. */
  preview(): ReadonlyMap<Owner, unknown> {
    this.#closed = true;
    return new Map(this.#states);
  }

  /** Prepares every owner before the runtime publishes any state. */
  publish(
    adapter: StateKernelAdapter<Owner, Transaction>,
    revision: number,
  ): Pick<StateKernelCommit<Owner, Transaction>, 'changes' | 'transactions'> {
    if (this.#closed) throw new SearError('State batch is closed.');
    this.#closed = true;
    if (adapter !== this.#adapter) throw new SearError('State batch belongs to another kernel.');
    if (revision !== this.#revision)
      for (const [owner, state] of this.#reads)
        if (!Object.is(state, adapter.read(owner))) throw new SearError('State batch read an obsolete owner revision.');
    const prepared = new Map<Owner, unknown>();
    for (const [owner, state] of this.#states) prepared.set(owner, adapter.prepare(owner, state));
    adapter.publish(prepared);
    return {
      transactions: Object.freeze(this.#transactions),
      changes: new Map([...this.#changes].map(([owner, transactions]) => [owner, Object.freeze(transactions)])),
    };
  }
}
