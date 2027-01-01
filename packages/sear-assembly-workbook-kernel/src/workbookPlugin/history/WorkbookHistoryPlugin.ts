import type { WorkbookCommandResult } from '../../WorkbookCommands';
import { type HistoryStatus } from '@searsuite/sear-foundation-common';

import { SearError } from '@searsuite/sear-foundation-error';
import { HistoryPlugin, type HistoryOwner } from '@searsuite/sear-assembly-plugin';
import {
  SessionStateRestorePhase,
  defineSessionState,
  type SessionStateRegistry,
} from '@searsuite/sear-assembly-plugin';
import { serializeSheetDocumentState, type SheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import { type WorkbookDocumentState, type WorkbookSheetId } from '@searsuite/sear-domain-workbook';
import { Injectable, Inject } from '@searsuite/sear-foundation-di';
import { defineStateObservation, type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { type WorkbookCommandBus } from '../../WorkbookCommandBus';
import { defineWorkbookCommand } from '../../WorkbookCommandDefinition';
import { WorkbookPlugin, type WorkbookPluginContext } from '../../WorkbookPluginContracts';
import {
  WorkbookHistoryAction,
  WorkbookTransaction,
  type WorkbookTransactionCommittedEvent,
  type WorkbookTransactionState,
} from '../../WorkbookTransaction';
import {
  WorkbookActiveSheetSessionStateDefinition,
  WorkbookSheetSessionsStateDefinition,
} from '../../WorkbookSessionState';

/** Reverts the most recent committed workbook structure mutation. */
export const UndoWorkbookCommand = defineWorkbookCommand<void, WorkbookCommandResult & { applied: boolean }>('workbook.undo');
/** Re-applies the most recently reverted workbook structure mutation. */
export const RedoWorkbookCommand = defineWorkbookCommand<void, WorkbookCommandResult & { applied: boolean }>('workbook.redo');

/** Current workbook structure undo/redo availability. */
export type WorkbookHistoryStatus = HistoryStatus;

/** Workbook transaction snapshots retained independently from SheetEditor history. */
export interface WorkbookHistoryEntry {
  readonly before: WorkbookTransactionState;
  readonly after: WorkbookTransactionState;
  undoOrder?: number;
  redoOrder?: number;
  /** Sheet content restored with this entry; other sheet content stays current. */
  readonly contentSheetIds?: readonly WorkbookSheetId[];
}

/** Workbook-local undo and redo stacks. */
export interface WorkbookHistorySessionState {
  readonly undoStack: readonly WorkbookHistoryEntry[];
  readonly redoStack: readonly WorkbookHistoryEntry[];
  readonly sequence?: number;
}

/** Session identity owned by workbook structural history. */
export const WorkbookHistorySessionStateDefinition =
  defineSessionState<WorkbookHistorySessionState>('workbook.history');

/** Typed workbook structural history status. */
export const WorkbookHistoryStatusObservation =
  defineStateObservation<WorkbookHistoryStatus>('workbook.history.status');


/** Built-in contributor for workbook structure and declared multi-sheet content history. */
@Injectable()
export class WorkbookHistoryPlugin extends WorkbookPlugin {
  public static readonly symbol = Symbol.for('WorkbookHistoryPlugin');

  readonly #state: HistoryOwner<WorkbookHistoryEntry>;
  readonly #history: HistoryPlugin;
  #sequence = 0;
  #runtime: WorkbookPluginContext['runtime'] | null = null;
  #initialized = false;

  public constructor(@Inject(HistoryPlugin.symbol) history: HistoryPlugin) {
    super();
    this.#history = history;
    this.#state = history.register<WorkbookHistoryEntry>('Workbook');
  }

  public registerCommands(commands: WorkbookCommandBus): void {
    commands.register(UndoWorkbookCommand, () => this.#executeHistory('undo'));
    commands.register(RedoWorkbookCommand, () => this.#executeHistory('redo'));
  }

  public registerObservations(observations: ObservationRegistry): void {
    observations.register(WorkbookHistoryStatusObservation, {
      getSnapshot: () => this.getStatus(),
      subscribe: (listener) => this.subscribe(listener),
    });
  }

  public registerSessionState(registry: SessionStateRegistry): void {
    if (this.#initialized) throw new SearError('Workbook history session restoration is closed for this editor.');
    registry.register(WorkbookHistorySessionStateDefinition, {
      restorePhase: SessionStateRestorePhase.BeforeInitialize,
      restoreAfter: [WorkbookActiveSheetSessionStateDefinition, WorkbookSheetSessionsStateDefinition],
      capture: () => ({
        undoStack: this.#state.undoStack.map(cloneHistoryEntry),
        redoStack: this.#state.redoStack.map(cloneHistoryEntry),
        sequence: this.#sequence,
      }),
      restore: (state) => {
        if (this.#initialized) throw new SearError('Workbook history session restoration is closed for this editor.');
        this.#state.replace(state.undoStack.map(cloneHistoryEntry), state.redoStack.map(cloneHistoryEntry));
        this.#sequence = Math.max(
          state.sequence ?? 0,
          ...[...this.#state.undoStack, ...this.#state.redoStack].flatMap((entry) => [entry.undoOrder ?? 0, entry.redoOrder ?? 0]),
        );
        this.#state.publish();
      },
    });
  }

  public initialize(context: WorkbookPluginContext): void {
    if (this.#initialized) throw new SearError('Workbook history plugin is already initialized.');
    this.#initialized = true;
    this.#runtime = context.runtime;
  }

  public onTransactionCommitted(event: WorkbookTransactionCommittedEvent): void {
    if (!this.#requireRuntime().commands.isExecuting()) {
      throw new SearError('Workbook history changes must run through editor.commands.run(...).');
    }
    switch (event.transaction.historyAction) {
      case WorkbookHistoryAction.Record:
        if (
          sameDocumentStructure(event.before.documentState, event.after.documentState) &&
          !event.transaction.contentSheetIds.some(
            (sheetId) =>
              event.before.documentState.sheetStates[sheetId] !== event.after.documentState.sheetStates[sheetId],
          )
        )
          return;
        this.#state.record({
          before: cloneTransactionState(event.before),
          after: cloneTransactionState(event.after),
          undoOrder: this.nextSequence(),
          ...(event.transaction.contentSheetIds.length
            ? { contentSheetIds: [...event.transaction.contentSheetIds] }
            : {}),
        });
        break;
      case WorkbookHistoryAction.Undo:
        this.#state.complete('undo', (entry) => { entry.redoOrder = this.nextSequence(); });
        break;
      case WorkbookHistoryAction.Redo:
        this.#state.complete('redo', (entry) => { entry.undoOrder = this.nextSequence(); });
        break;
      default:
        return;
    }
    this.#state.publish();
  }

  public onWorkbookDestroy(): void {
    this.assertRuntimeWriteAllowed();
    this.#runtime = null;
    this.#state.dispose();
  }

  public getStatus(): WorkbookHistoryStatus {
    return this.#history.getStatus();
  }

  public getOrderStatus(): { undoOrder?: number; redoOrder?: number } {
    return {
      ...(this.#state.undoStack.at(-1)?.undoOrder !== void 0 ? { undoOrder: this.#state.undoStack.at(-1)!.undoOrder } : {}),
      ...(this.#state.redoStack.at(-1)?.redoOrder !== void 0 ? { redoOrder: this.#state.redoStack.at(-1)!.redoOrder } : {}),
    };
  }

  public nextSequence(): number {
    const runtime = this.#requireRuntime();
    if (!runtime.commands.isExecuting() && !runtime.sheets.getActiveClient().commands.isExecuting())
      throw new SearError('Workbook history order allocation requires an owning Workbook or Sheet command.');
    return ++this.#sequence;
  }

  /** Exposes only multi-sheet content entries to the mounted Sheet history adapter. */
  public getContentMoveStatus(): WorkbookHistoryStatus {
    return {
      canUndo: (this.#state.undoStack.at(-1)?.contentSheetIds?.length ?? 0) > 1,
      canRedo: (this.#state.redoStack.at(-1)?.contentSheetIds?.length ?? 0) > 1,
    };
  }

  #executeHistory(action: 'undo' | 'redo') {
    const runtime = this.#requireRuntime();
    const entry = this.#state.peek(action);
    if (!entry) return { ...runtime.createCommandResult(false), applied: false };
    const target = action === 'undo' ? entry.before : entry.after;
    const transaction = new WorkbookTransaction(
      action === 'undo' ? UndoWorkbookCommand.id : RedoWorkbookCommand.id,
      action === 'undo' ? WorkbookHistoryAction.Undo : WorkbookHistoryAction.Redo,
      entry.contentSheetIds ?? [],
    );
    transaction.addStep(`${transaction.id}:restore`, (current) => {
      const expected = action === 'undo' ? entry.after.documentState : entry.before.documentState;
      for (const sheetId of entry.contentSheetIds ?? []) {
        const live = current.documentState.sheetStates[sheetId];
        const recorded = expected.sheetStates[sheetId];
        if (
          !live ||
          !recorded ||
          JSON.stringify(serializeSheetDocumentState(live)) !== JSON.stringify(serializeSheetDocumentState(recorded))
        ) {
          throw new SearError(`Sheet "${sheetId}" changed after the cross-sheet move; undo its newer edits first.`);
        }
      }
      const documentState = mergeCurrentSheetStates(
        current.documentState,
        target.documentState,
        entry.contentSheetIds ?? [],
      );
      return {
        documentState,
        activeSheetId: chooseRestoredActiveSheet(current.activeSheetId, target.activeSheetId, documentState),
      };
    });
    return { ...runtime.executeTransaction(transaction), applied: true };
  }

  public subscribe(listener: (status: WorkbookHistoryStatus) => void): () => void {
    return this.#history.subscribe(listener);
  }

  #requireRuntime(): WorkbookPluginContext['runtime'] {
    if (this.#runtime) return this.#runtime;
    throw new SearError('WorkbookHistoryPlugin has not been initialized.');
  }
}

function mergeCurrentSheetStates(
  current: WorkbookDocumentState<SheetDocumentState>,
  target: WorkbookDocumentState<SheetDocumentState>,
  contentSheetIds: readonly WorkbookSheetId[],
): WorkbookDocumentState<SheetDocumentState> {
  const contentSheets = new Set(contentSheetIds);
  return {
    ...target,
    sheets: target.sheets.map((sheet) => ({ ...sheet })),
    sheetStates: Object.fromEntries(
      target.sheets.map((sheet) => [
        sheet.id,
        contentSheets.has(sheet.id)
          ? target.sheetStates[sheet.id]
          : current.sheetStates[sheet.id] ?? target.sheetStates[sheet.id],
      ]),
    ),
  };
}

function chooseRestoredActiveSheet(
  current: WorkbookSheetId,
  fallback: WorkbookSheetId,
  documentState: WorkbookDocumentState<SheetDocumentState>,
): WorkbookSheetId {
  const currentSheet = documentState.sheets.find((sheet) => sheet.id === current);
  if (currentSheet && !currentSheet.hidden) return current;
  const fallbackSheet = documentState.sheets.find((sheet) => sheet.id === fallback);
  return fallbackSheet && !fallbackSheet.hidden
    ? fallback
    : (documentState.sheets.find((sheet) => !sheet.hidden)?.id as WorkbookSheetId);
}

function cloneHistoryEntry(entry: WorkbookHistoryEntry): WorkbookHistoryEntry {
  return {
    before: cloneTransactionState(entry.before),
    after: cloneTransactionState(entry.after),
    ...(entry.undoOrder !== void 0 ? { undoOrder: entry.undoOrder } : {}),
    ...(entry.redoOrder !== void 0 ? { redoOrder: entry.redoOrder } : {}),
    ...(entry.contentSheetIds ? { contentSheetIds: [...entry.contentSheetIds] } : {}),
  };
}

function cloneTransactionState(state: WorkbookTransactionState): WorkbookTransactionState {
  return {
    activeSheetId: state.activeSheetId,
    documentState: {
      ...state.documentState,
      sheets: state.documentState.sheets.map((sheet) => ({ ...sheet })),
      sheetStates: { ...state.documentState.sheetStates },
    },
  };
}

function sameDocumentStructure(
  left: WorkbookDocumentState<SheetDocumentState>,
  right: WorkbookDocumentState<SheetDocumentState>,
): boolean {
  return (
    JSON.stringify(left.sheets) === JSON.stringify(right.sheets) &&
    JSON.stringify(left.metadata) === JSON.stringify(right.metadata)
  );
}
