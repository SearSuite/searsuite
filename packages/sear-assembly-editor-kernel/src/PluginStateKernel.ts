import {
  clonePluginStateForStaging,
  cloneSessionStateValue,
  Plugin,
  type PluginKey,
  PluginManager,
} from '@searsuite/sear-assembly-plugin';
import { type OTOperation } from '@searsuite/sear-domain-ot';
import { Transaction } from '@searsuite/sear-domain-transaction';
import { StateKernel, type StateKernelCommit } from '@searsuite/sear-domain-state';
import { SearError } from '@searsuite/sear-foundation-error';
import { type Platform } from '@searsuite/sear-foundation-platform';

/** Atomic publication authority for editors with one registered state per plugin. */
export interface OwnerPublication {
  /** Version assigned to the owner at the end of the committed batch. */
  readonly revision: number;
  /** Detached edits for this owner, in their original commit order. */
  readonly transactions: readonly Transaction<OTOperation>[];
}

interface CommandAuthority {
  isExecuting(): boolean;
  runWithoutMutationAuthority<T>(callback: () => T): T;
}

interface StateOwner extends Plugin<unknown> {
  apply(state: unknown, transaction: Transaction<OTOperation>): unknown;
  onTransactionCommitted?(transaction: Transaction<OTOperation>, batch?: readonly Transaction<OTOperation>[]): void;
  registerState(): { key: PluginKey; state: unknown };
  prepareCommittedState(state: unknown): unknown;
}

/** Stages owner reductions, verifies guarded writes and publishes one atomic revision. */
export abstract class PluginStateKernel<Owner extends StateOwner> {
  readonly #kernel: StateKernel<Owner, Transaction<OTOperation>>;
  readonly #commitToken = {};
  readonly #observeCommits: (listener: () => void) => () => void;
  readonly #observeOwners = new Map<string, (listener: (publication: OwnerPublication | null) => void) => () => void>();
  readonly #ownerToken: object;
  #sealed = false;
  #registrationClosed = false;
  #committed: ((batch: readonly Transaction<OTOperation>[]) => void) | undefined;

  readonly #family: string;
  readonly #ownerType: abstract new (...args: never[]) => Owner;
  readonly #plugins: PluginManager;
  readonly #commands: CommandAuthority;
  readonly #platform: Platform;
  protected constructor(
    family: string,
    ownerType: abstract new (...args: never[]) => Owner,
    plugins: PluginManager,
    commands: CommandAuthority,
    platform: Platform,
    ownerToken: object,
    actionNames: (operation: OTOperation) => readonly string[],
  ) {
    this.#ownerToken = ownerToken;
    this.#family = family;
    this.#ownerType = ownerType;
    this.#plugins = plugins;
    this.#commands = commands;
    this.#platform = platform;
    this.#plugins.enforceWriteBoundary(this.#commitToken);
    this.#kernel = new StateKernel(
      {
        forEachOwner: (transaction, visit) => {
          const actions = new Set(transaction.operations.flatMap(actionNames));
          this.#plugins.forEach((plugin) => {
            if (
              plugin.key.key === transaction.pluginKey.key ||
              plugin.interestedIn.includes('*') ||
              plugin.interestedIn.some((action) => actions.has(action))
            )
              visit(plugin as Owner);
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
      (error) => this.#warn(error),
      commands.runWithoutMutationAuthority.bind(commands),
    );
    this.#observeCommits = this.#kernel.createObserver(() => undefined);
  }

  /** Adopts one plugin's initial state and reserves publication for the kernel. */
  public registerPlugin(plugin: Owner): void {
    if (this.#registrationClosed) throw new SearError(`${this.#family} plugin registration is closed.`);
    if (!(plugin instanceof this.#ownerType))
      throw new SearError(`${this.#family} registration requires a ${this.#family}Plugin.`);
    if (plugin.getState !== Plugin.prototype.getState || plugin.setState !== Plugin.prototype.setState)
      throw new SearError(`${this.#family} plugins must use guarded Plugin state accessors.`);
    this.#plugins.registerPlugin(plugin, this.#commitToken);
    this.#observeOwners.set(
      plugin.key.key,
      this.#kernel.createObserver(({ changes, revision }) => {
        const transactions = changes.get(plugin);
        return transactions ? { revision, transactions: cloneSessionStateValue(transactions) } : null;
      }),
    );
    const registration = plugin.registerState();
    if (registration.key.key !== plugin.key.key)
      throw new SearError(`${this.#family} plugin must own its registered state.`);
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
  public closeRegistration(committed?: (batch: readonly Transaction<OTOperation>[]) => void): void {
    if (this.#registrationClosed) throw new SearError(`${this.#family} plugin registration is already closed.`);
    this.#committed = committed;
    this.#registrationClosed = true;
  }

  /** Only the assembly may attach raw consumers before startup completes. */
  public registerPublicationConsumer(
    listener: (commit: StateKernelCommit<Owner, Transaction<OTOperation>>) => void,
    ownerToken: object,
  ): () => void {
    if (ownerToken !== this.#ownerToken)
      throw new SearError('Raw publications require the assembly owner.', { family: this.#family });
    return this.#kernel.registerConsumer(listener);
  }

  /** Seals owner transaction metadata at startup. */
  public seal(assertWrite: () => void, ownerToken: object): void {
    if (this.#sealed) throw new SearError('Kernel is already sealed.', { family: this.#family });
    if (ownerToken !== this.#ownerToken)
      throw new SearError('Kernel sealing requires its editor owner.', { family: this.#family });
    this.#sealed = true;
    this.#kernel.sealPublicationRegistration();
    this.#plugins.forEach((plugin) => {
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
    if (!this.#commands.isExecuting()) throw new SearError(`${this.#family} mutations require a command.`);
    const transactions = transaction instanceof Transaction ? [transaction] : transaction;
    const batch = this.#kernel.begin();
    for (const entry of transactions) {
      const target = this.#plugins.getAllPlugins().find((plugin) => plugin.key.key === entry.pluginKey.key);
      if (!(target instanceof this.#ownerType))
        throw new SearError(`Unknown ${this.#family} transaction owner.`, { owner: entry.pluginKey.key });
      batch.stage(entry, target);
    }
    if (!batch.hasChanges) return;
    const commit = this.#kernel.commit(batch);
    try {
      if (commit.transactions.length) this.#committed?.(commit.transactions);
    } catch (error) {
      this.#warn(error);
    }
    this.#commands.runWithoutMutationAuthority(() => {
      for (const [plugin, entries] of commit.changes) {
        for (const entry of entries) {
          try {
            plugin.onTransactionCommitted?.(cloneSessionStateValue(entry), cloneSessionStateValue(commit.transactions));
          } catch (error) {
            this.#warn(error);
          }
        }
      }
    });
    this.#kernel.notify(commit);
  }

  /** Listen once per committed batch across all owners. Returns an unsubscribe function. */
  public subscribe(listener: () => void): () => void {
    return this.#observeCommits(listener);
  }

  /** Watch commits for one plugin key. An absent owner produces no notifications. */
  public subscribeOwner(key: PluginKey, listener: (publication: OwnerPublication) => void): () => void {
    const observe = this.#observeOwners.get(key.key);
    if (!observe) return () => {};
    return observe((publication) => {
      if (publication) listener(publication);
    });
  }

  /** Release committed state and remove plugins using the assembly’s teardown token. */
  public destroy(token?: object): void {
    if (token !== this.#ownerToken)
      throw new SearError(`${this.#family} kernel cleanup requires its editor owner.`);
    this.#committed = undefined;
    this.#kernel.destroy();
    this.#plugins.clearPlugins(this.#commitToken);
  }

  #warn(error: unknown): void {
    try {
      this.#platform.warn(`${this.#family} commit listener failed.`, error);
    } catch {
      /* Diagnostics do not invalidate a committed state. */
    }
  }
}
