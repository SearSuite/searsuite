import { type StateKernelCommit } from '@searsuite/sear-domain-state';
import { createTransaction, type Transaction } from '@searsuite/sear-domain-transaction';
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
  for (const [owner, transactions] of publication.changes) {
    changes.set(Object.freeze({ key: Object.freeze({ key: owner.key.key }) }), Object.freeze(transactions.map((transaction) =>
      createTransaction(
        Object.freeze({ key: transaction.pluginKey.key }),
        clonePluginStateForStaging(transaction.operations),
        clonePluginStateForStaging(transaction.meta),
      ),
    )));
  }
  return Object.freeze({
    revision: publication.revision,
    changes,
    effect: clonePluginStateForStaging(publication.effect),
  });
}
