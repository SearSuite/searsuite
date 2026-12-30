import { type StateKernelCommit } from '@searsuite/sear-domain-state';
import { createTransaction, TRANSACTION_LINEAGE_META_KEY, type Transaction } from '@searsuite/sear-domain-transaction';
import type { CommandCommitContext } from './Pipeline';
import type { PluginManager } from './PluginManager';
import { type Plugin } from './Plugin';
import { type PluginKey } from './PluginKey';
import { clonePluginStateForStaging } from './clonePluginStateForStaging';

/** A detached kernel publication containing owner identities and transaction data. */
export type PluginPublicationSnapshot<Effect> = StateKernelCommit<{ readonly key: PluginKey }, Transaction, Effect>;

/** Copies detailed publication data for an independent observer without exposing live owners. */
export function snapshotPluginPublication<Effect>(
  publication: StateKernelCommit<Plugin<unknown>, Transaction, Effect>,
): PluginPublicationSnapshot<Effect> {
  const changes = new Map<{ readonly key: PluginKey }, readonly Transaction[]>();
  const snapshots = new Map<Transaction, Transaction>();
  const snapshot = (transaction: Transaction) => {
    const retained = snapshots.get(transaction);
    if (retained) return retained;
    const copy = copyTransaction(transaction, Object.freeze({ key: transaction.pluginKey.key }));
    snapshots.set(transaction, copy);
    return copy;
  };
  for (const [owner, transactions] of publication.changes) {
    changes.set(Object.freeze({ key: Object.freeze({ key: owner.key.key }) }), Object.freeze(transactions.map(snapshot)));
  }
  return Object.freeze({
    revision: publication.revision,
    transactions: Object.freeze(publication.transactions.map(snapshot)),
    changes,
    effect: clonePluginStateForStaging(publication.effect),
  });
}

function copyTransaction(transaction: Transaction, key: PluginKey): Transaction {
  return createTransaction(
    key,
    clonePluginStateForStaging(transaction.operations),
    clonePluginStateForStaging(transaction.meta),
  );
}

/** Give each listener a detached batch, preserving owner keys and entry identity within that batch. */
export function notifyTransactionPlugins(
  plugins: PluginManager,
  transactions: readonly Transaction[],
  warn: (error: unknown) => void,
  command?: CommandCommitContext,
): void {
  if (!transactions.length) return;
  const tokens = transactions.map((entry) => entry.getMeta<symbol>(TRANSACTION_LINEAGE_META_KEY) ?? Symbol());
  const batches = new Map<Plugin<unknown>, readonly Transaction[]>();
  for (let index = 0; index < transactions.length; index++) {
    plugins.forEach((plugin) => {
      if (!plugin.onTransactionCommitted) return;
      try {
        let batch = batches.get(plugin);
        if (!batch) {
          batch = Object.freeze(transactions.map((entry, i) =>
            copyTransaction(entry, entry.pluginKey).setMeta(TRANSACTION_LINEAGE_META_KEY, tokens[i]),
          ));
          batches.set(plugin, batch);
        }
        plugin.onTransactionCommitted(batch[index]!, batch, command);
      } catch (error) {
        warn(error);
      }
    });
  }
}
