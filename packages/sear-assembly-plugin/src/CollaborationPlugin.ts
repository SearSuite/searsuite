import type { CollaborationContribution, CollaborationEngineEffect } from '@searsuite/sear-domain-collaboration';
import { OTClone, type OTOperation } from '@searsuite/sear-domain-ot';
import { createTransaction, TRANSACTION_ORIGIN_META_KEY, TransactionOrigin, type Transaction } from '@searsuite/sear-domain-transaction';
import { type Container, Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { runOutsideCommandExecution } from './CommandExecutionScope';
import { BusinessServicePlugin } from './BusinessServicePlugin';
import { PluginManager } from './PluginManager';

type RemoteEffect = Omit<Extract<CollaborationEngineEffect, { kind: 'applyRemote' }>, 'kind'>;
type Commit = { readonly transactions: readonly Transaction<OTOperation>[] };
type CommitSource = (consume: (commit: Commit) => void) => () => void;
const commitSource = Symbol('CollaborationCommitSource');

/** Bind the kernel's ordered publication stream privately during editor assembly. */
export function registerCollaborationCommitSource(
  container: Container,
  source: CommitSource,
  channelOwner: 'host' | 'editor',
): void {
  if (container.hasBinding(commitSource))
    throw new SearError('Collaboration commit source is already registered.', { source: String(commitSource) });
  // An editor-owned channel applies its own guarded state first. Host code must never inherit that authority.
  const subscribe: CommitSource = channelOwner === 'host'
    ? (consume) => source((commit) => runOutsideCommandExecution(() => consume(commit)))
    : source;
  container.registerBorrowedInstance(commitSource, subscribe);
}

/** One resource channel may outlive a mounted editor. Transport ownership stays with the host. */
export interface EditorCollaborationChannel {
  /** Register the operation codec and transform rules for one state owner. */
  registerContributor(contribution: CollaborationContribution): void;
  /** Deliver incoming effects to this editor until the returned cleanup runs. */
  attachRemoteApplier(apply: (effect: RemoteEffect) => void): () => void;
  /** Send a committed local operation batch with its owning feature's identifier. */
  submitLocal(ownerId: string, operations: readonly OTOperation[]): void;
}

/** The only writer is the feature adapter. Remote deliveries are consumed once by a typed command. */
export interface CollaborationOwner {
  /** Attach the remote receiver and dispatch each delivery through an editor command. */
  start(dispatch: (delivery: number) => void): void;
  /** Consume the pending delivery once and produce a remote transaction. */
  receive(delivery: number): Transaction<OTOperation>;
  /** Decode a batch with the registered owner's operation codec. */
  decode(input: Pick<RemoteEffect, 'operations' | 'ownerId'>): Transaction<OTOperation>;
  /** Detach the receiver and discard any pending delivery. */
  dispose(): void;
}

/** Shared discovery, delivery and echo suppression for one editor's registered OT owners. */
@Injectable()
export class CollaborationPlugin extends BusinessServicePlugin {
  /** DI token for the editor-local CollaborationPlugin. */
  public static readonly symbol = Symbol.for('CollaborationPlugin');
  readonly #plugins: PluginManager;
  readonly #commits: CommitSource;

  /** Resolve operation owners through this editor's plugin manager. */
  public constructor(
    @Inject(PluginManager.symbol) plugins: PluginManager,
    @Inject(commitSource) commits: CommitSource,
  ) {
    super('CollaborationPlugin');
    this.#plugins = plugins;
    this.#commits = commits;
  }

  /** Connect one editor's registered transaction owners to the supplied resource channel. */
  public register(channel: EditorCollaborationChannel): CollaborationOwner {
    const plugins = this.#plugins, commits = this.#commits;
    let detach: (() => void) | undefined;
    let unsubscribe: (() => void) | undefined;
    const disposed = () => this.disposed;
    let sequence = 0;
    let pending: RemoteEffect | undefined;
    const dispose = this.initialize(() => {
      pending = undefined;
      const release = detach;
      detach = undefined;
      try {
        release?.();
      } finally {
        unsubscribe?.();
        unsubscribe = undefined;
      }
    });
    const decode = (input: Pick<RemoteEffect, 'operations' | 'ownerId'>) => {
      if (disposed()) throw new SearError('Collaboration plugin has been released.');
      const owner = plugins.getCollaborativeTransactionPlugin(input.ownerId);
      const contract = owner?.transactionOT;
      if (!owner || !contract?.collaborative)
        throw new SearError('Unregistered collaboration owner.', { ownerId: input.ownerId });
      return createTransaction(owner.key, contract.definition.decode(input.operations), {
        [TRANSACTION_ORIGIN_META_KEY]: TransactionOrigin.Remote,
      });
    };
    return Object.freeze({
      start(dispatch: (delivery: number) => void) {
        if (disposed()) throw new SearError('Collaboration plugin has been released.');
        if (detach) return;
        for (const owner of plugins.getCollaborativeTransactionPlugins()) {
          const contract = owner.transactionOT;
          if (!contract?.collaborative) continue;
          channel.registerContributor({
            ownerId: contract.ownerId,
            definition: contract.definition,
            ...(contract.relations ? { relations: contract.relations } : {}),
          });
        }
        // Kernel notifications are ordered by revision, even when a listener runs a nested command.
        unsubscribe ??= commits(({ transactions }) => {
          for (const transaction of transactions) {
            if (disposed()) break;
            if (!transaction.operations.length || transaction.getMeta(TRANSACTION_ORIGIN_META_KEY) === TransactionOrigin.Remote) continue;
            const contract = plugins.getTransactionOTContribution(transaction);
            if (contract?.collaborative) channel.submitLocal(contract.ownerId, OTClone(transaction.operations));
          }
        });
        const release = channel.attachRemoteApplier((effect) => {
          if (disposed()) throw new SearError('Collaboration plugin has been released.');
          if (pending) throw new SearError('Nested collaboration delivery before dispatch.');
          pending = effect;
          try {
            dispatch(++sequence);
          } finally {
            pending = undefined;
          }
        });
        // An initial queued delivery may cause a synchronous editor teardown.
        if (disposed()) release();
        else detach = release;
      },
      receive(delivery: number) {
        if (!pending || delivery !== sequence) throw new SearError('No pending collaboration delivery.');
        const effect = pending;
        pending = undefined;
        return decode(effect);
      },
      decode,
      dispose,
    });
  }
}
