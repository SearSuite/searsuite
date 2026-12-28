import type { ScopedCommandBus } from '@searsuite/sear-assembly-commands';
import type { EditorLifecycleStack, PluginManager } from '@searsuite/sear-assembly-plugin';
import type { CollaborationContribution, CollaborationEngineEffect } from '@searsuite/sear-domain-collaboration';
import type { OTOperation } from '@searsuite/sear-domain-ot';
import { createTransaction, TRANSACTION_ORIGIN_META_KEY, TransactionOrigin } from '@searsuite/sear-domain-transaction';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { SearError } from '@searsuite/sear-foundation-error';
import type { EditorPluginRuntime } from './EditorPlugin';

type RemoteEffect = Omit<Extract<CollaborationEngineEffect, { kind: 'applyRemote' }>, 'kind'>;

/** Host-owned resource channel. Rebase and wire decoding belong to the shared collaboration engine. */
export interface EditorCollaborationChannel {
  registerContributor(contribution: CollaborationContribution): void;
  attachRemoteApplier(apply: (effect: RemoteEffect) => void): () => void;
  submitLocal(ownerId: string, operations: readonly OTOperation[]): void;
}

/** Keep remote data private to the mounted channel. Dispatch only a one-use delivery identity. */
export function attachEditorCollaboration<S extends string>(
  channel: EditorCollaborationChannel,
  plugins: PluginManager,
  kernel: Pick<EditorPluginRuntime<unknown>, 'commit' | 'subscribeOwner'>,
  commands: ScopedCommandBus<S>,
  lifecycle: EditorLifecycleStack,
  family: string,
): () => void {
  const deliver = defineCommand<S, number, void>(family.toLowerCase() + '.collaboration.receive');
  let sequence = 0;
  let pending: RemoteEffect | undefined;
  commands.register(deliver, (id) => {
    const effect = id === sequence ? pending : undefined;
    if (!effect) throw new SearError('No pending collaboration delivery.');
    pending = undefined;
    const owner = plugins.getCollaborativeTransactionPlugin(effect.ownerId);
    const contract = owner?.transactionOT;
    if (!owner || !contract?.collaborative)
      throw new SearError('Unregistered collaboration owner.', { ownerId: effect.ownerId });
    const operations = contract.definition.decode(effect.operations);
    if (operations.length)
      kernel.commit(
        createTransaction(owner.key, operations, { [TRANSACTION_ORIGIN_META_KEY]: TransactionOrigin.Remote }),
      );
  });
  return () => {
    for (const owner of plugins.getCollaborativeTransactionPlugins()) {
      const contract = owner.transactionOT;
      if (!contract?.collaborative) continue;
      channel.registerContributor({
        ownerId: contract.ownerId,
        definition: contract.definition,
        ...(contract.relations ? { relations: contract.relations } : {}),
      });
      lifecycle.add(
        kernel.subscribeOwner(owner.key, ({ transactions }) => {
          for (const transaction of transactions) {
            if (transaction.pluginKey.key !== owner.key.key || !transaction.operations.length) continue;
            if (transaction.getMeta(TRANSACTION_ORIGIN_META_KEY) === TransactionOrigin.Remote) continue;
            channel.submitLocal(contract.ownerId, transaction.operations);
          }
        }),
      );
    }
    lifecycle.add(
      channel.attachRemoteApplier((effect) => {
        if (pending) throw new SearError('Nested collaboration delivery before dispatch.');
        const id = ++sequence;
        pending = effect;
        try {
          commands.run(deliver, id);
        } finally {
          pending = undefined;
        }
      }),
    );
  };
}
