import type { QueryDefinition, QueryRegistry, ScopedCommandBus } from '@searsuite/sear-assembly-commands';
import {
  type HistoryDirection,
  type HistoryPlugin,
  type PluginManager,
  type SessionStateRegistry,
  SessionStateRestorePhase,
  defineSessionState,
} from '@searsuite/sear-assembly-plugin';
import { OTClone, type OTOperation } from '@searsuite/sear-domain-ot';
import { createTransaction, TRANSACTION_ORIGIN_META_KEY, TransactionOrigin, type Transaction } from '@searsuite/sear-domain-transaction';
import type { CommandDefinition, HistoryStatus } from '@searsuite/sear-foundation-common';
import { SearError } from '@searsuite/sear-foundation-error';
import type { ObservationRegistry, StateObservationDefinition } from '@searsuite/sear-foundation-subscription';
import type { EditorPluginRuntime } from './EditorPlugin';

export interface EditorHistoryDefinitions<S extends string> {
  readonly undo: CommandDefinition<S, void, boolean>;
  readonly redo: CommandDefinition<S, void, boolean>;
  readonly query: QueryDefinition<void, HistoryStatus>;
  readonly observation: StateObservationDefinition<HistoryStatus>;
}

type Edit = Transaction<OTOperation>;
interface Entry {
  undo: Edit[];
  redo: Edit[];
}

interface SavedEdit {
  readonly ownerId: string;
  readonly operations: unknown;
}

interface SavedHistory {
  readonly undoStack: SavedEdit[][];
  readonly redoStack: SavedEdit[][];
}

/** Owner-scoped OT replay for Base and Board. Restore stable wire IDs to this editor's local plugin keys. */
export function createEditorHistory<S extends string>(
  history: HistoryPlugin,
  plugins: PluginManager,
  runtime: EditorPluginRuntime<ScopedCommandBus<S>>,
  definitions: EditorHistoryDefinitions<S>,
  family: string,
) {
  const state = history.register<Entry>(family);

  function entryFrom(transactions: readonly Edit[], direction: HistoryDirection): Entry {
    const retained = transactions.map((edit) => createTransaction(edit.pluginKey, OTClone(edit.operations)));
    const inverse = retained.map((edit) => {
      const definition = plugins.getTransactionOTContribution(edit)?.definition;
      if (!definition?.invert) throw new SearError('Missing history OT definition.');
      return createTransaction(edit.pluginKey, definition.invert(edit.operations));
    }).reverse();
    return direction === 'undo' ? { undo: retained, redo: inverse } : { undo: inverse, redo: retained };
  }

  function save(entry: Entry): SavedEdit[] {
    return entry.redo.map((edit) => {
      const contribution = plugins.getTransactionOTContribution(edit);
      if (!contribution) throw new SearError('Missing history owner.');
      return { ownerId: contribution.ownerId, operations: contribution.definition.encode(edit.operations) };
    });
  }

  function registerSessionState(session: SessionStateRegistry): void {
    const owners = new Map(plugins.getAllPlugins().flatMap((plugin) =>
      plugin.transactionOT?.definition.invert ? [[plugin.transactionOT.ownerId, plugin] as const] : [],
    ));
    function restore(edits: SavedEdit[]): Entry {
      const transactions = edits.map(({ ownerId, operations }) => {
        const owner = owners.get(ownerId);
        if (!owner?.transactionOT) throw new SearError('Unknown history owner.', { ownerId });
        return createTransaction(owner.key, owner.transactionOT.definition.decode(operations));
      });
      if (!transactions.length || transactions.some((edit) => !edit.operations.length))
        throw new SearError('Empty history entry.');
      return entryFrom(transactions, 'redo');
    }
    session.register(defineSessionState<SavedHistory>(family.toLowerCase() + '.history'), {
      restorePhase: SessionStateRestorePhase.BeforeInitialize,
      capture: () => state.undoStack.length || state.redoStack.length
        ? { undoStack: state.undoStack.map(save), redoStack: state.redoStack.map(save) }
        : undefined,
      restore: (snapshot) => state.replace(snapshot.undoStack.map(restore), snapshot.redoStack.map(restore)),
    });
  }

  // Identity, rather than a caller-supplied metadata flag, authorizes a stack transition.
  const pending = new WeakMap<Edit, { direction: HistoryDirection; size: number; completed: boolean }>();
  function replay(direction: HistoryDirection): boolean {
    const entry = state.peek(direction);
    if (!entry) return false;
    const edits = entry[direction].map((edit) => createTransaction(edit.pluginKey, OTClone(edit.operations), {
      [TRANSACTION_ORIGIN_META_KEY]: TransactionOrigin.History,
    }));
    // A reducer can decline even the first edit. Any accepted edit identifies the same replay.
    const attempt = { direction, size: edits.length, completed: false };
    for (const edit of edits) pending.set(edit, attempt);
    try {
      runtime.commit(edits);
      return attempt.completed;
    } finally {
      for (const edit of edits) pending.delete(edit);
    }
  }

  function consume(batch: readonly Edit[]): void {
    const attempt = pending.get(batch[0]!);
    if (attempt) {
      state.complete(attempt.direction, (entry) => {
        if (attempt.size !== batch.length) Object.assign(entry, entryFrom(batch, attempt.direction));
      });
      attempt.completed = true;
    } else {
      const edits = batch.filter((edit) => edit.operations.length && plugins.getTransactionOTContribution(edit)?.definition.invert);
      if (!edits.length) return;
      if (edits.some((edit) => edit.getMeta(TRANSACTION_ORIGIN_META_KEY) === TransactionOrigin.Remote)) {
        state.rebase(edits, (entry, remote, action) => {
          let other = remote;
          const transformed: Edit[] = [];
          for (const retained of entry[action]) {
            let local = retained;
            const next: Edit[] = [];
            for (const incoming of other) {
              const pair = plugins.transformTransactionPair(local, incoming);
              local = createTransaction(local.pluginKey, pair.left);
              if (pair.right.length) next.push(createTransaction(incoming.pluginKey, pair.right));
            }
            if (local.operations.length) transformed.push(local);
            other = next;
          }
          return transformed.length ? { entry: entryFrom(transformed, action), other } : { other };
        });
      } else {
        state.record(entryFrom(edits, 'redo'));
      }
    }
    state.publish();
  }

  // Only the assembly captures consume. The DI service and public registries cannot replay callbacks.
  const adapter = {
    registerCommands(commands: ScopedCommandBus<S>): void {
      commands.register(definitions.undo, () => replay('undo'));
      commands.register(definitions.redo, () => replay('redo'));
    },
    registerQueries(queries: QueryRegistry): void {
      queries.register(definitions.query, () => history.getStatus());
    },
    registerObservations(observations: ObservationRegistry): void {
      observations.register(definitions.observation, {
        getSnapshot: () => history.getStatus(),
        subscribe: (listener) => history.subscribe(listener),
      });
    },
    registerSessionState,
    onEditorDestroy: state.dispose,
  };
  return { adapter, consume };
}
