import { defineEventObservation, type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { type OTEncodedValue } from '@searsuite/sear-domain-ot';
import { type SheetKernel, type SheetKernelPublication } from './SheetKernel';

import { SheetCommitObservation } from './SheetCommitObservation';

/** Changes to one persisted owner within an atomic sheet publication. */
export interface SheetOwnerChange {
  /** Stable document module keys whose committed state should be refreshed. */
  readonly modules: readonly string[];
  /** Versioned owner operations in application order, or null when the owner must be queried. */
  readonly detail: {
    readonly family: string;
    readonly version: number;
    readonly batches: readonly OTEncodedValue[];
  } | null;
}

/** Detached changes to persisted sheet state in a single commit. */
export interface SheetChangesEvent {
  readonly revision: number;
  readonly changes: readonly SheetOwnerChange[];
}

/** Emits future document commits for this sheet. */
export const SheetChangesObservation = defineEventObservation<SheetChangesEvent>('sheet.changes');

/** Describe owner operations through their own codecs, including extensions with custom operation families. */
export function describeSheetChanges(commit: SheetKernelPublication): SheetOwnerChange[] {
  const changes: SheetOwnerChange[] = [];
  for (const [owner, transactions] of commit.changes) {
    if (!owner.documentState) continue;
    const contributions = Array.isArray(owner.documentState) ? owner.documentState : [owner.documentState];
    if (!contributions.length) continue;
    const codec = owner.transactionOT?.definition;
    let detail: SheetOwnerChange['detail'] = null;
    if (codec && transactions.every((tx) => tx.pluginKey.key === owner.key.key && tx.operations.length > 0)) {
      try {
        detail = {
          family: codec.id,
          version: codec.version,
          batches: transactions.map((tx) => codec.encode(tx.operations)),
        };
      } catch {
        // An extension may accept local values outside its wire format. Preserve the owner invalidation.
      }
    }
    changes.push({ modules: contributions.map((contribution) => contribution.key), detail });
  }
  return changes;
}

/** Registers the common committed-state observations for any mounted Sheet kernel. */
export function registerSheetCommitObservations(kernel: SheetKernel, observations: ObservationRegistry): void {
  observations.register(SheetCommitObservation, {
    getSnapshot: () => kernel.getCommitSnapshot(),
    subscribe: (listener) => kernel.subscribeCommits(listener),
  });
  observations.register(SheetChangesObservation, {
    subscribe: (listener) => kernel.subscribePublications((commit) => {
      const changes = describeSheetChanges(commit);
      if (changes.length) listener({ revision: commit.revision, changes });
    }),
  });
}
