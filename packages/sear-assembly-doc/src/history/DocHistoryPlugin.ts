import { defineDocQuery, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { type HistoryStatus } from '@searsuite/sear-foundation-common';
import { createDocSelectionChangeMap, createDocSelectionOTStep } from '@searsuite/sear-domain-commands';

import {
  DocCommandBus,
  defineDocCommand,
  type DocCommandContext,
  type DocCommandResult,
  type DocEditorCommand,
} from '@searsuite/sear-assembly-commands';
import {
  Pipeline,
  PluginKey,
  SessionStateRestorePhase,
  defineSessionState,
  HistoryPlugin,
  registerPluginServices,
  type HistoryOwner,
  type SessionStateRegistry,
} from '@searsuite/sear-assembly-plugin';
import { getPrimaryDocSelection, isDocTextSelection, type DocSelectionState, type RichDocNode, cloneDocSelectionState, captureDocSelectionState, createDocTextSelectionState } from '@searsuite/sear-domain-doc';
import { OTClone, OTTransformPriority, RichDocOT, RichDocTransactionOTRelation, type RichDocOTOperation } from '@searsuite/sear-domain-ot';
import { createTransaction, type Transaction, TRANSACTION_ORIGIN_META_KEY, TransactionOrigin } from '@searsuite/sear-domain-transaction';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { defineStateObservation, type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { captureDocument, documentsEqual, exportDocument, type DocumentVersion } from '../input/DocDocumentVersion';
import { DocEditingStatePlugin, DocEditingTransactionMeta } from '../input/DocEditingStatePlugin';

import { DocPlugin, type DocPluginRuntime, type DocPluginRuntimeContext, type DocPluginServiceContext } from '../plugin/DocPluginContracts';

import { DocSelectionSessionStateDefinition } from '../selection/DocSelectionPlugin';

/** Routes a history action to the editor owning the current draft before committed history. */
export const EditDocDraftHistoryCommand = defineDocCommand<'undo' | 'redo'>('doc.draft.history');
/** Reverts the most recent committed document mutation. */
export const UndoDocCommand = defineDocCommand<void>('doc.undo');
/** Re-applies the most recently undone document mutation. */
export const RedoDocCommand = defineDocCommand<void>('doc.redo');

/** Current document undo/redo availability. */
export type DocHistoryStatus = HistoryStatus;

/** Detached before/after snapshots for one committed document mutation. */
export interface DocHistoryEntry {
  /** RichDoc OT operations committed by the document mutation. */
  readonly operations?: readonly RichDocOTOperation[];
  readonly beforeDocument: RichDocNode[];
  readonly beforeSelection: DocSelectionState;
  readonly afterDocument: RichDocNode[];
  readonly afterSelection: DocSelectionState;
}

/** Document-local undo and redo stacks retained during editor remounts. */
export interface DocHistorySessionState {
  readonly undoStack: readonly DocHistoryEntry[];
  readonly redoStack: readonly DocHistoryEntry[];
}

/** Stable session-state identity owned by document history. */
export const DocHistorySessionStateDefinition = defineSessionState<DocHistorySessionState>('doc.history');

/** Undo/redo availability exposed as an editor-local state observation. */
export const DocHistoryStatusObservation = defineStateObservation<DocHistoryStatus>('doc.history.status');

/** Reads history availability without accessing the history owner. */
export const ReadDocHistoryStatusQuery = defineDocQuery<void, DocHistoryStatus>('doc.history.readStatus');

interface RetainedEntry extends Omit<DocHistoryEntry, 'beforeDocument' | 'afterDocument'> {
  readonly beforeDocument: DocumentVersion;
  readonly afterDocument: DocumentVersion;
}

interface HistoryPluginState {
  lastDocument: DocumentVersion;
  lastSelection: DocSelectionState;
}

const HistoryActionMeta = 'doc.history.action';

/** Tracks committed document snapshots and contributes transaction-safe undo/redo commands. */
@Injectable()
export class DocHistoryPlugin extends DocPlugin<null> {
  public readonly repaint = true;
  public readonly reflow = true;
  readonly #input: DocEditingStatePlugin;
  readonly #plugin: HistoryPlugin;
  readonly #entries: HistoryOwner<RetainedEntry>;

  public static override registerServices({ container }: DocPluginServiceContext): void {
    registerPluginServices(container, [HistoryPlugin], 'Doc');
  }

  /** DI token for resolving DocHistoryPlugin. */
  public static readonly symbol = Symbol.for('DocHistoryPlugin');

  #runtime: DocPluginRuntime | null = null;
  #history: HistoryPluginState = {
    lastDocument: captureDocument([]),
    lastSelection: createDefaultSelection(),
  };
  #initialized = false;

  public constructor(
    @Inject(DocEditingStatePlugin.symbol)
    input: DocEditingStatePlugin,
    @Inject(HistoryPlugin.symbol) history: HistoryPlugin,
  ) {
    super({
      key: new PluginKey('DocHistory'),
      state: null,
    });
    this.#input = input;
    this.#plugin = history;
    this.#entries = history.register<RetainedEntry>('Doc');
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(UndoDocCommand, () => this.#createHistoryCommand('undo'));
    commands.register(RedoDocCommand, () => this.#createHistoryCommand('redo'));
  }

  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadDocHistoryStatusQuery, () => this.getStatus());
  }

  public registerObservations(observations: ObservationRegistry): void {
    observations.register(DocHistoryStatusObservation, {
      getSnapshot: this.getStatus.bind(this),
      subscribe: this.subscribe.bind(this),
    });
  }

  public registerSessionState(registry: SessionStateRegistry): void {
    if (this.#initialized) throw new SearError('Doc history session restoration is closed for this editor.');
    registry.register(DocHistorySessionStateDefinition, {
      restorePhase: SessionStateRestorePhase.BeforeInitialize,
      restoreAfter: [DocSelectionSessionStateDefinition],
      capture: this.#captureSessionState.bind(this),
      restore: this.#restoreSessionState.bind(this),
    });
  }

  /** Binds business commands and aligns history with the restored state. */
  public initialize(context: DocPluginRuntimeContext): void {
    if (this.#initialized) throw new SearError('Doc history plugin is already initialized.');
    this.#runtime = context.runtime;
    this.#initialized = true;
    const current = this.#captureCurrentState();
    const state = this.#history;
    state.lastDocument = current.document;
    state.lastSelection = current.selection;
  }

  public onEditorDestroy(): void {
    this.assertRuntimeWriteAllowed();
    this.#runtime = null;
    this.#entries.dispose();
  }

  /** Updates history only after Core has committed the owning document transaction. */
  public onTransactionCommitted(transaction: Transaction, batch?: readonly Transaction[]): void {
    if (transaction.pluginKey?.key !== DocEditingStatePlugin.pluginKey.key) return;
    if (!this.#requireRuntime().commands.isExecuting()) {
      throw new SearError('Doc history changes must run through editor.commands.run(...).');
    }
    // Every callback observes the final state of the entire atomic batch.
    const edits = batch?.filter((item) => item.pluginKey?.key === DocEditingStatePlugin.pluginKey.key) ?? [transaction];
    if (edits[0] !== transaction) return;
    const action = transaction.getMeta<'undo' | 'redo'>(HistoryActionMeta);
    const state = this.#history;
    const current = this.#captureCurrentState();

    if (transaction.getMeta(TRANSACTION_ORIGIN_META_KEY) === TransactionOrigin.Remote) {
      const remote = edits.flatMap((edit) => edit.operations) as RichDocOTOperation[];
      this.#entries.rebase(remote, (entry, other, direction) => {
        if (!entry.operations?.length) return null;
        const retained = direction === 'undo' ? RichDocOT.invert([...entry.operations]) : entry.operations;
        const pair = RichDocTransactionOTRelation.transformPair(retained, other, OTTransformPriority.RIGHT);
        if (!pair.left.length) return { other: pair.right };
        const operations = direction === 'undo' ? RichDocOT.invert(pair.left) : pair.left;
        // On the undo branch the incoming edit is based on the after-state.
        // The transformed peer edit belongs to the before-state. Redo reverses those roles.
        const before = this.#rebaseSelection(entry.beforeSelection, entry.beforeDocument,
          direction === 'undo' ? pair.right : other);
        const after = this.#rebaseSelection(entry.afterSelection, entry.afterDocument,
          direction === 'undo' ? other : pair.right);
        return {
          entry: {
            operations,
            beforeSelection: before.selection,
            beforeDocument: before.document,
            afterSelection: after.selection,
            afterDocument: after.document,
          },
          other: pair.right,
        };
      });
    } else if (action === 'undo' || action === 'redo') {
      this.#entries.complete(action);
    } else if (!documentsEqual(state.lastDocument, current.document)) {
      this.#entries.record({
        operations: OTClone(edits.flatMap((edit) => edit.operations) as RichDocOTOperation[]),
        beforeDocument: state.lastDocument,
        beforeSelection: cloneDocSelectionState(state.lastSelection),
        afterDocument: current.document,
        afterSelection: cloneDocSelectionState(current.selection),
      });
    }

    state.lastDocument = current.document;
    state.lastSelection = current.selection;
    this.#entries.publish();
  }

  public getStatus(): DocHistoryStatus {
    return this.#plugin.getStatus();
  }

  public subscribe(listener: (status: DocHistoryStatus) => void): () => void {
    return this.#plugin.subscribe(listener);
  }

  public registerState() {
    return { key: this.key, state: null, dataEngine: { enabled: false } };
  }

  public apply(_state: null, _transaction: Transaction): null {
    return null;
  }

  #rebaseSelection(selection: DocSelectionState, document: DocumentVersion, remote: RichDocOTOperation[]) {
    if (!remote.length) return { selection, document };
    const registry = this.#input.selectionRegistry;
    if (registry.requiresDocumentMapping(selection)) {
      // Table and draft coordinates need the actual historical grid before and after the peer edit.
      const mapped = this.#input.apply(
        { pendingDoc: exportDocument(document), docSelection: selection, preferredX: null },
        createTransaction(DocEditingStatePlugin.pluginKey, remote),
      );
      if (!mapped) throw new SearError('Unable to rebase the retained Doc selection.');
      return { selection: captureDocSelectionState(mapped.docSelection), document: captureDocument(mapped.pendingDoc) };
    }
    // Path and text positions map from the OT steps alone. Avoid materializing every retained document.
    const current = this.#input.session.pendingDoc;
    const changes = createDocSelectionChangeMap(createDocSelectionOTStep(remote), current, current);
    return { selection: registry.map(selection, changes), document };
  }

  #createHistoryCommand(action: 'undo' | 'redo'): DocEditorCommand {
    const plugin = this;
    const id = action === 'undo' ? UndoDocCommand.id : RedoDocCommand.id;
    return {
      id,
      execute(_context: DocCommandContext): DocCommandResult {
        const pipeline = new Pipeline(id);
        const selectionOwner = getPrimaryDocSelection(plugin.#input.session.docSelection);
        const commands = plugin.#requireRuntime().commands;
        if (selectionOwner && isDocTextSelection(selectionOwner) && selectionOwner.draft &&
            commands.has(EditDocDraftHistoryCommand)) {
          commands.run(EditDocDraftHistoryCommand, action);
          return { pipeline };
        }
        const entry = plugin.#entries.peek(action);
        if (!entry) return { pipeline };
        const document = action === 'undo' ? entry.beforeDocument : entry.afterDocument;
        const selection = action === 'undo' ? entry.beforeSelection : entry.afterSelection;
        const operations = entry.operations;
        const transaction =
          operations && operations.length > 0
            ? createTransaction(
                DocEditingStatePlugin.pluginKey,
                action === 'undo' ? RichDocOT.invert([...operations]) : OTClone([...operations]),
              ).setMeta(DocEditingTransactionMeta.ReplaceSelection, cloneDocSelectionState(selection))
            : plugin.#input.createReplaceDocumentTransaction(exportDocument(document), cloneDocSelectionState(selection));
        transaction.setMeta(HistoryActionMeta, action).setMeta(TRANSACTION_ORIGIN_META_KEY, TransactionOrigin.History);
        pipeline.addTransaction(id, transaction);
        return { pipeline, effects: [{ type: 'reset-caret-blink' }] };
      },
    };
  }

  #captureSessionState(): DocHistorySessionState {
    const state = this.#entries;
    return {
      undoStack: cloneHistoryStack(state.undoStack),
      redoStack: cloneHistoryStack(state.redoStack),
    };
  }

  #restoreSessionState(snapshot: DocHistorySessionState): void {
    if (this.#initialized) throw new SearError('Doc history session restoration is closed for this editor.');
    const current = this.#captureCurrentState();
    this.#entries.replace(restoreHistoryStack(snapshot.undoStack), restoreHistoryStack(snapshot.redoStack));
    this.#history = {
      lastDocument: current.document,
      lastSelection: current.selection,
    };
    this.#entries.publish();
  }

  #captureCurrentState(): { document: DocumentVersion; selection: DocSelectionState } {
    return {
      document: captureDocument(this.#input.session.pendingDoc),
      selection: captureDocSelectionState(this.#input.session.docSelection),
    };
  }

  #requireRuntime(): DocPluginRuntime {
    if (!this.#runtime) throw new SearError('DocHistoryPlugin is not configured.');
    return this.#runtime;
  }
}

function restoreHistoryStack(stack: readonly DocHistoryEntry[]): RetainedEntry[] {
  return stack.map((entry) => ({
    ...(entry.operations ? { operations: OTClone([...entry.operations]) } : {}),
    beforeDocument: captureDocument(entry.beforeDocument),
    beforeSelection: cloneDocSelectionState(entry.beforeSelection),
    afterDocument: captureDocument(entry.afterDocument),
    afterSelection: cloneDocSelectionState(entry.afterSelection),
  }));
}

function cloneHistoryStack(stack: readonly RetainedEntry[]): DocHistoryEntry[] {
  return stack.map((entry) => ({
    ...(entry.operations ? { operations: OTClone([...entry.operations]) } : {}),
    beforeDocument: exportDocument(entry.beforeDocument),
    beforeSelection: cloneDocSelectionState(entry.beforeSelection),
    afterDocument: exportDocument(entry.afterDocument),
    afterSelection: cloneDocSelectionState(entry.afterSelection),
  }));
}

function createDefaultSelection(): DocSelectionState {
  return createDocTextSelectionState({ anchor: { path: [0, 0], offset: 0 }, head: { path: [0, 0], offset: 0 } });
}
