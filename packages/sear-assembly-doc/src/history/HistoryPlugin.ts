import { defineDocQuery, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { type HistoryStatus } from '@searsuite/sear-foundation-common';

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
  runOutsideCommandExecution,
  type SessionStateRegistry,
} from '@searsuite/sear-assembly-plugin';
import { type DocSelection, type RichDocNode } from '@searsuite/sear-domain-doc';
import { OTClone, RichDocOT, type RichDocOTOperation } from '@searsuite/sear-domain-ot';
import { createTransaction, type Transaction } from '@searsuite/sear-domain-transaction';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform } from '@searsuite/sear-foundation-platform';
import { defineStateObservation, type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { captureDocument, documentsEqual, exportDocument, type DocumentVersion } from '../input/DocDocumentVersion';
import { DocEditingStatePlugin, DocEditingTransactionMeta } from '../input/DocEditingStatePlugin';

import { DocPlugin, type DocPluginRuntime, type DocPluginRuntimeContext } from '../plugin/DocPluginContracts';

import { DocSelectionSessionStateDefinition } from '../selection/DocSelectionPlugin';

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
  readonly beforeSelection: DocSelection;
  readonly afterDocument: RichDocNode[];
  readonly afterSelection: DocSelection;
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
  undoStack: RetainedEntry[];
  redoStack: RetainedEntry[];
  lastDocument: DocumentVersion;
  lastSelection: DocSelection;
}

const HistoryActionMeta = 'doc.history.action';
const MaxHistoryEntries = 100;

/** Tracks committed document snapshots and contributes transaction-safe undo/redo commands. */
@Injectable()
export class HistoryPlugin extends DocPlugin<null> {
  public readonly repaint = true;
  public readonly reflow = true;
  readonly #input: DocEditingStatePlugin;
  readonly #platform: Platform | undefined;

  /** DI token for resolving HistoryPlugin. */
  public static readonly symbol = Symbol.for('HistoryPlugin');

  readonly #listeners = new Set<(status: DocHistoryStatus) => void>();
  #runtime: DocPluginRuntime | null = null;
  #history: HistoryPluginState = {
    undoStack: [],
    redoStack: [],
    lastDocument: captureDocument([]),
    lastSelection: createDefaultSelection(),
  };
  #initialized = false;

  public constructor(
    @Inject(DocEditingStatePlugin.symbol)
    input: DocEditingStatePlugin,
    @Inject(Platform.symbol)
    platform?: Platform,
  ) {
    super({
      key: new PluginKey('DocHistory'),
      state: null,
    });
    this.#input = input;
    this.#platform = platform;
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
    this.#listeners.clear();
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

    if (action === 'undo') {
      const entry = state.undoStack.pop();
      if (entry) state.redoStack.push(entry);
    } else if (action === 'redo') {
      const entry = state.redoStack.pop();
      if (entry) state.undoStack.push(entry);
    } else if (!documentsEqual(state.lastDocument, current.document)) {
      state.undoStack.push({
        operations: OTClone(edits.flatMap((edit) => edit.operations) as RichDocOTOperation[]),
        beforeDocument: state.lastDocument,
        beforeSelection: cloneSelection(state.lastSelection),
        afterDocument: current.document,
        afterSelection: cloneSelection(current.selection),
      });
      trimHistory(state.undoStack);
      state.redoStack.length = 0;
    }

    state.lastDocument = current.document;
    state.lastSelection = current.selection;
    this.#emitStatus();
  }

  public getStatus(): DocHistoryStatus {
    const state = this.#history;
    return { canUndo: state.undoStack.length > 0, canRedo: state.redoStack.length > 0 };
  }

  public subscribe(listener: (status: DocHistoryStatus) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  public registerState() {
    return { key: this.key, state: null, dataEngine: { enabled: false } };
  }

  public apply(_state: null, _transaction: Transaction): null {
    return null;
  }

  #createHistoryCommand(action: 'undo' | 'redo'): DocEditorCommand {
    const plugin = this;
    const id = action === 'undo' ? UndoDocCommand.id : RedoDocCommand.id;
    return {
      id,
      execute(_context: DocCommandContext): DocCommandResult {
        const pipeline = new Pipeline(id);
        const state = plugin.#history;
        const stack = action === 'undo' ? state.undoStack : state.redoStack;
        const entry = stack[stack.length - 1];
        if (!entry) return { pipeline };
        const document = action === 'undo' ? entry.beforeDocument : entry.afterDocument;
        const selection = action === 'undo' ? entry.beforeSelection : entry.afterSelection;
        const operations = entry.operations;
        const transaction =
          operations && operations.length > 0
            ? createTransaction(
                DocEditingStatePlugin.pluginKey,
                action === 'undo' ? RichDocOT.invert([...operations]) : OTClone([...operations]),
              ).setMeta(DocEditingTransactionMeta.ReplaceSelection, cloneSelection(selection))
            : plugin.#input.createReplaceDocumentTransaction(exportDocument(document), cloneSelection(selection));
        transaction.setMeta(HistoryActionMeta, action);
        pipeline.addTransaction(id, transaction);
        return { pipeline, effects: [{ type: 'reset-caret-blink' }] };
      },
    };
  }

  #captureSessionState(): DocHistorySessionState {
    const state = this.#history;
    return {
      undoStack: cloneHistoryStack(state.undoStack),
      redoStack: cloneHistoryStack(state.redoStack),
    };
  }

  #restoreSessionState(snapshot: DocHistorySessionState): void {
    if (this.#initialized) throw new SearError('Doc history session restoration is closed for this editor.');
    const current = this.#captureCurrentState();
    this.#history = {
      undoStack: restoreHistoryStack(snapshot.undoStack),
      redoStack: restoreHistoryStack(snapshot.redoStack),
      lastDocument: current.document,
      lastSelection: current.selection,
    };
    this.#emitStatus();
  }

  #captureCurrentState(): { document: DocumentVersion; selection: DocSelection } {
    return {
      document: captureDocument(this.#input.session.pendingDoc),
      selection: cloneSelection(this.#input.session.docSelection),
    };
  }

  #emitStatus(): void {
    const status = this.getStatus();
    runOutsideCommandExecution(() =>
      this.#listeners.forEach((listener) => {
        try {
          listener(status);
        } catch (error) {
          this.#platform?.warn('Doc history listener failed.', error);
        }
      }),
    );
  }

  #requireRuntime(): DocPluginRuntime {
    if (!this.#runtime) throw new SearError('HistoryPlugin is not configured.');
    return this.#runtime;
  }
}

function restoreHistoryStack(stack: readonly DocHistoryEntry[]): RetainedEntry[] {
  return stack.slice(-MaxHistoryEntries).map((entry) => ({
    ...(entry.operations ? { operations: OTClone([...entry.operations]) } : {}),
    beforeDocument: captureDocument(entry.beforeDocument),
    beforeSelection: cloneSelection(entry.beforeSelection),
    afterDocument: captureDocument(entry.afterDocument),
    afterSelection: cloneSelection(entry.afterSelection),
  }));
}

function cloneHistoryStack(stack: readonly RetainedEntry[]): DocHistoryEntry[] {
  return stack.map((entry) => ({
    ...(entry.operations ? { operations: OTClone([...entry.operations]) } : {}),
    beforeDocument: exportDocument(entry.beforeDocument),
    beforeSelection: cloneSelection(entry.beforeSelection),
    afterDocument: exportDocument(entry.afterDocument),
    afterSelection: cloneSelection(entry.afterSelection),
  }));
}

function trimHistory(stack: RetainedEntry[]): void {
  if (stack.length > MaxHistoryEntries) stack.splice(0, stack.length - MaxHistoryEntries);
}

function cloneSelection(selection: DocSelection): DocSelection {
  return {
    anchor: { ...selection.anchor, path: [...selection.anchor.path] },
    head: { ...selection.head, path: [...selection.head.path] },
  };
}

function createDefaultSelection(): DocSelection {
  return {
    anchor: { path: [0, 0], offset: 0 },
    head: { path: [0, 0], offset: 0 },
  };
}
