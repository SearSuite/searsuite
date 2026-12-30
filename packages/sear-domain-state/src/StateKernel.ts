import { SearError } from '@searsuite/sear-foundation-error';
import { type StateKernelAdapter, type StateKernelCommit } from './StateKernelContracts';
import { StateKernelBatch } from './StateKernelBatch';

/** Atomic state staging and ordered commit notifications, independent of input and rendering. */
export class StateKernel<Owner, Transaction, Effect = never> {
  readonly #adapter: StateKernelAdapter<Owner, Transaction>;
  readonly #onError: (error: unknown) => void;
  readonly #consumers = new Set<(commit: StateKernelCommit<Owner, Transaction, Effect>) => void>();
  readonly #runObserver: <Value>(callback: () => Value) => Value;
  #publicationRegistrationClosed = false;
  readonly #listeners = new Set<(commit: StateKernelCommit<Owner, Transaction, Effect>) => void>();
  readonly #pending = new Map<StateKernelCommit<Owner, Transaction, Effect>, boolean>();
  #revision = 0;
  #notifying = false;
  #destroyed = false;

  /** Creates a kernel over exclusively owned state and no-throw publication operations. */
  constructor(
    adapter: StateKernelAdapter<Owner, Transaction>,
    onError: (error: unknown) => void = () => {},
    runObserver: <Value>(callback: () => Value) => Value = (callback) => callback(),
  ) {
    this.#adapter = adapter;
    this.#onError = onError;
    this.#runObserver = runObserver;
  }

  /** Current state-publication revision; failed and preview batches do not advance it. */
  get revision(): number {
    return this.#revision;
  }

  /** Begins a detached batch; the caller may discard it without publishing anything. */
  begin(): StateKernelBatch<Owner, Transaction> {
    if (this.#destroyed) throw new SearError('State kernel is destroyed.');
    return new StateKernelBatch(this.#adapter, this.#revision);
  }

  /** Publishes all prepared owner states before any listener can run. */
  commit(batch: StateKernelBatch<Owner, Transaction>, effect?: Effect): StateKernelCommit<Owner, Transaction, Effect> {
    if (this.#destroyed) throw new SearError('State kernel is destroyed.');
    const { changes, transactions } = batch.publish(this.#adapter, this.#revision);
    const commit = Object.freeze({ revision: ++this.#revision, changes, transactions, effect });
    this.#pending.set(commit, false);
    return commit;
  }

  /** Releases a commit after composition-owned post-commit work, preserving nested commit order. */
  notify(commit: StateKernelCommit<Owner, Transaction, Effect>): void {
    if (this.#destroyed) return;
    if (!this.#pending.has(commit)) throw new SearError('Unknown or already delivered state commit.');
    this.#pending.set(commit, true);
    if (this.#notifying) return;
    this.#notifying = true;
    try {
      for (const [next, ready] of this.#pending) {
        if (!ready) break;
        this.#pending.delete(next);
        this.#deliver(this.#consumers, next);
        if (this.#listeners.size)
          this.#runObserver(() => this.#deliver(this.#listeners, next));
      }
    } finally {
      this.#notifying = false;
    }
  }

  /** Registers an assembly-owned projection consumer before the editor becomes live. */
  registerConsumer(consumer: (commit: StateKernelCommit<Owner, Transaction, Effect>) => void): () => void {
    this.#assertPublicationRegistrationOpen();
    this.#consumers.add(consumer);
    return () => { this.#consumers.delete(consumer); };
  }

  /** Registers an observation projection. Each listener receives its own projected data without write authority. */
  createObserver<Value>(
    project: (commit: StateKernelCommit<Owner, Transaction, Effect>) => Value,
  ): (listener: (value: Value) => void) => () => void {
    this.#assertPublicationRegistrationOpen();
    return (listener) => {
      if (this.#destroyed) throw new SearError('State kernel is destroyed.');
      const deliver = (commit: StateKernelCommit<Owner, Transaction, Effect>) => listener(project(commit));
      this.#listeners.add(deliver);
      return () => { this.#listeners.delete(deliver); };
    };
  }

  /** Prevents a live editor from acquiring new raw publication consumers or projections. */
  sealPublicationRegistration(): void {
    this.#publicationRegistrationClosed = true;
  }

  #assertPublicationRegistrationOpen(): void {
    if (this.#destroyed || this.#publicationRegistrationClosed)
      throw new SearError('State kernel publication registration is closed.');
  }

  #deliver(
    listeners: Set<(commit: StateKernelCommit<Owner, Transaction, Effect>) => void>,
    commit: StateKernelCommit<Owner, Transaction, Effect>,
  ): void {
    for (const listener of [...listeners]) {
      if (!listeners.has(listener)) continue;
      try {
        listener(commit);
      } catch (error) {
        try {
          this.#onError(error);
        } catch {
          /* Diagnostics cannot invalidate committed state. */
        }
      }
    }
  }

  /** Releases subscriptions without invoking presentation cleanup or changing stored data. */
  destroy(): void {
    this.#destroyed = true;
    this.#consumers.clear();
    this.#listeners.clear();
    this.#pending.clear();
  }
}
