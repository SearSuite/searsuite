import { type BoardOwnerPublication, BoardPlugin } from '@searsuite/sear-assembly-board';
import { type BoardCommandBus } from '@searsuite/sear-assembly-commands';
import {
  clonePluginStateForStaging,
  cloneSessionStateValue,
  Plugin,
  type PluginKey,
  PluginManager,
} from '@searsuite/sear-assembly-plugin';
import { type OTOperation } from '@searsuite/sear-domain-ot';
import { Transaction } from '@searsuite/sear-domain-transaction';
import { StateKernel } from '@searsuite/sear-domain-state';
import { SearError } from '@searsuite/sear-foundation-error';
import { type Platform } from '@searsuite/sear-foundation-platform';

/** Atomic publication authority for all registered Board business owners. */
export class BoardKernel {
  public static readonly symbol = Symbol.for('BoardKernel');
  readonly #kernel: StateKernel<BoardPlugin<unknown>, Transaction<OTOperation>>;
  readonly #commitToken = {};
  readonly #observeCommits: (listener: () => void) => () => void;
  readonly #observeOwners = new Map<string, (listener: (publication: BoardOwnerPublication | null) => void) => () => void>();
  #teardownToken: object | undefined;
  #registrationClosed = false;

  public constructor(
    private readonly plugins: PluginManager,
    private readonly commands: BoardCommandBus,
    private readonly platform: Platform,
  ) {
    this.plugins.enforceWriteBoundary(this.#commitToken);
    this.#kernel = new StateKernel(
      {
        forEachOwner: (transaction, visit) => {
          const actions = new Set(
            transaction.operations.flatMap((operation) => Object.keys(operation).filter((key) => key !== 'p')),
          );
          this.plugins.forEach((plugin) => {
            if (
              plugin.key.key === transaction.pluginKey.key ||
              plugin.interestedIn.includes('*') ||
              plugin.interestedIn.some((action) => actions.has(action))
            )
              visit(plugin as BoardPlugin<unknown>);
          });
        },
        read: (plugin) => plugin.getState(),
        clone: clonePluginStateForStaging,
        apply: (plugin, state, transaction) => plugin.apply(state, transaction),
        prepare: (plugin, state) => plugin.prepareCommittedState(state),
        publish: (states) => {
          for (const [plugin, state] of states) Plugin.prototype.setState.call(plugin, state, this.#commitToken);
        },
      },
      (error) => this.warn(error),
      commands.runWithoutMutationAuthority.bind(commands),
    );
    this.#observeCommits = this.#kernel.createObserver(() => undefined);
  }

  /** Adopts one plugin's initial state and reserves publication for the kernel. */
  public registerPlugin(plugin: BoardPlugin<unknown>): void {
    if (this.#registrationClosed) throw new SearError('Board plugin registration is closed.');
    if (!(plugin instanceof BoardPlugin)) throw new SearError('Board registration requires a BoardPlugin.');
    if (plugin.getState !== Plugin.prototype.getState || plugin.setState !== Plugin.prototype.setState)
      throw new SearError('Board plugins must use guarded Plugin state accessors.');
    this.plugins.registerPlugin(plugin, this.#commitToken);
    this.#observeOwners.set(plugin.key.key, this.#kernel.createObserver(({ changes, revision }) => {
      const transactions = changes.get(plugin);
      return transactions ? { revision, transactions: cloneSessionStateValue(transactions) } : null;
    }));
    const registration = plugin.registerState();
    if (registration.key.key !== plugin.key.key) throw new SearError('Board plugin must own its registered state.');
    Plugin.prototype.setState.call(plugin, plugin.prepareCommittedState(registration.state));
    Plugin.prototype.enforceStateWriteBoundary.call(plugin, this.#commitToken);
    const key = plugin.key;
    Object.defineProperties(plugin, {
      pluginKey: { value: key, writable: false, configurable: false },
      key: { get: () => key, configurable: false },
      getState: { value: Plugin.prototype.getState, writable: false, configurable: false },
      setState: { value: Plugin.prototype.setState, writable: false, configurable: false },
    });
  }

  /** Freezes the owner inventory before feature contributions initialize. */
  public closeRegistration(): void {
    this.#registrationClosed = true;
    this.#kernel.sealPublicationRegistration();
  }

  /** Seals owner transaction metadata at startup. */
  public seal(assertWrite: () => void, teardownToken: object): void {
    this.#teardownToken = teardownToken;
    this.plugins.forEach((plugin) => {
      Plugin.prototype.enforceRuntimeWriteBoundary.call(plugin, assertWrite);
      plugin.sealRuntimeWrites?.();
      Plugin.prototype.sealRuntimeMetadata.call(plugin);
      Plugin.prototype.sealRuntimeMethods.call(plugin);
      Object.defineProperty(plugin, 'prepareCommittedState', {
        value: Reflect.get(plugin, 'prepareCommittedState'),
        writable: false,
        configurable: false,
      });
    });
  }

  /** Stages and publishes every transaction atomically through command authority. */
  public commit(transaction: Transaction<OTOperation> | readonly Transaction<OTOperation>[]): void {
    if (!this.commands.isExecuting()) throw new SearError('Board mutations require a command.');
    const transactions = transaction instanceof Transaction ? [transaction] : transaction;
    const batch = this.#kernel.begin();
    let changed = false;
    for (const entry of transactions) {
      if (!this.plugins.getAllPlugins().some((plugin) => plugin.key.key === entry.pluginKey.key))
        throw new SearError('Unknown Board transaction owner.', { owner: entry.pluginKey.key });
      if (batch.stage(entry)) changed = true;
    }
    if (!changed) return;
    const commit = this.#kernel.commit(batch);
    this.commands.runWithoutMutationAuthority(() => {
      for (const [plugin, entries] of commit.changes) {
        for (const entry of entries) {
          try {
            plugin.onTransactionCommitted?.(cloneSessionStateValue(entry), cloneSessionStateValue(transactions));
          } catch (error) {
            this.warn(error);
          }
        }
      }
    });
    this.#kernel.notify(commit);
  }

  public subscribe(listener: () => void): () => void {
    return this.#observeCommits(listener);
  }

  public subscribeOwner(key: PluginKey, listener: (publication: BoardOwnerPublication) => void): () => void {
    const observe = this.#observeOwners.get(key.key);
    if (!observe) return () => {};
    return observe((publication) => { if (publication) listener(publication); });
  }

  public destroy(token?: object): void {
    if (this.#teardownToken && token !== this.#teardownToken)
      throw new SearError('Board kernel cleanup requires its editor owner.');
    this.#kernel.destroy();
    this.plugins.clearPlugins(this.#commitToken);
  }

  private warn(error: unknown): void {
    try {
      this.platform.warn('Board commit listener failed.', error);
    } catch {
      /* Diagnostics do not invalidate a committed state. */
    }
  }
}
