import type { HistoryStatus } from '@searsuite/sear-foundation-common';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform } from '@searsuite/sear-foundation-platform';
import { BusinessServicePlugin } from './BusinessServicePlugin';
import { runOutsideCommandExecution } from './CommandExecutionScope';

/** Select the source stack for a history operation. */
export type HistoryDirection = 'undo' | 'redo';

/** Exclusive mutation port kept private by the domain's committed-transaction adapter. */
export interface HistoryOwner<Entry> {
  /** Recorded entries available to undo, with the next entry at the end. */
  readonly undoStack: readonly Entry[];
  /** Undone entries available to redo, with the next entry at the end. */
  readonly redoStack: readonly Entry[];
  /** Inspect the next entry in the requested direction without moving it. */
  peek(direction: HistoryDirection): Entry | undefined;
  /** Append an edit or replace the latest grouped edit and clear the redo stack. */
  record(entry: Entry, replaceTop?: boolean): void;
  /** Move the next entry to the opposite stack after its optional preparation succeeds. */
  complete(direction: HistoryDirection, prepare?: (entry: Entry) => void): void;
  /** Restore the two stacks from a local editing session. */
  replace(undo: readonly Entry[], redo: readonly Entry[]): void;
  /** Transform retained entries against a remote change and remove invalidated entries. */
  rebase<Remote>(
    remote: Remote,
    transform: (entry: Entry, other: Remote, direction: HistoryDirection) => { entry?: Entry; other: Remote } | null,
  ): void;
  /** Notify subscribers after the domain has applied a history change. */
  publish(): void;
  /** Clear retained entries and release status subscriptions. */
  dispose(): void;
}

const MaxHistoryEntries = 100;

/** Editor-local history. Domain plugins describe entries and produce transactions, never own stacks. */
@Injectable()
export class HistoryPlugin extends BusinessServicePlugin {
  /** DI token for the editor-local HistoryPlugin. */
  public static readonly symbol = Symbol.for('HistoryPlugin');
  readonly #platform: Platform;
  readonly #listeners = new Set<(status: HistoryStatus) => void>();
  #read: (() => HistoryStatus) | undefined;

  /** Use the editor's diagnostics channel to report subscriber failures. */
  public constructor(@Inject(Platform.symbol) platform: Platform) {
    super('HistoryPlugin');
    this.#platform = platform;
  }

  /** Claim the editor's only writer at assembly time. Read-only consumers resolve this plugin through DI. */
  public register<Entry>(family: string, status?: (local: HistoryStatus) => HistoryStatus): HistoryOwner<Entry> {
    let undo: Entry[] = [];
    let redo: Entry[] = [];
    const dispose = this.initialize(() => {
      undo = [];
      redo = [];
      this.#listeners.clear();
      this.#read = undefined;
    });
    this.#read = () => {
      const local = { canUndo: undo.length > 0, canRedo: redo.length > 0 };
      return status ? status(local) : local;
    };
    const assertActive = () => {
      if (this.disposed) throw new SearError('History owner has been released.');
    };
    return Object.freeze({
      get undoStack() { return undo; },
      get redoStack() { return redo; },
      peek: (direction: HistoryDirection) => (direction === 'undo' ? undo : redo).at(-1),
      record: (entry: Entry, replaceTop = false) => {
        assertActive();
        if (replaceTop) undo.pop();
        undo.push(entry);
        if (undo.length > MaxHistoryEntries) undo.shift();
        redo.length = 0;
      },
      complete: (direction: HistoryDirection, prepare?: (entry: Entry) => void) => {
        assertActive();
        const [from, to]: [Entry[], Entry[]] = direction === 'undo' ? [undo, redo] : [redo, undo];
        const entry = from.at(-1);
        if (entry === undefined) return;
        prepare?.(entry);
        from.pop();
        to.push(entry);
        if (to.length > MaxHistoryEntries) to.shift();
      },
      replace: (previous: readonly Entry[], next: readonly Entry[]) => {
        assertActive();
        undo = previous.slice(-MaxHistoryEntries);
        redo = next.slice(-MaxHistoryEntries);
      },
      rebase: <Remote>(
        remote: Remote,
        transform: (entry: Entry, other: Remote, direction: HistoryDirection) => { entry?: Entry; other: Remote } | null,
      ) => {
        assertActive();
        const rebaseStack = (stack: Entry[], direction: HistoryDirection) => {
          let other = remote;
          const next: Entry[] = [];
          for (let i = stack.length - 1; i >= 0; i--) {
            const pair = transform(stack[i]!, other, direction);
            if (!pair) break;
            if (pair.entry !== undefined) next.push(pair.entry);
            other = pair.other;
          }
          return next.reverse();
        };
        try {
          const previous = rebaseStack(undo, 'undo');
          const next = rebaseStack(redo, 'redo');
          undo = previous;
          redo = next;
        } catch (error) {
          // A stale inverse must never overwrite a remote change.
          undo = [];
          redo = [];
          this.#platform.warn(`${family} history could not be rebased.`, error);
        }
      },
      publish: () => {
        if (this.disposed || !this.#listeners.size) return;
        runOutsideCommandExecution(() => {
          const snapshot = this.getStatus();
          for (const listener of this.#listeners) {
            try {
              listener({ ...snapshot });
            } catch (error) {
              try {
                this.#platform.warn(`${family} history listener failed.`, error);
              } catch {
                // Diagnostics must not invalidate the committed edit or suppress the other listeners.
              }
            }
          }
        });
      },
      dispose,
    });
  }

  /** Read the current undo and redo availability for the bound editor. */
  public getStatus(): HistoryStatus {
    return this.#read?.() ?? { canUndo: false, canRedo: false };
  }

  /** Observe history availability until the returned cleanup runs. */
  public subscribe(listener: (status: HistoryStatus) => void): () => void {
    if (this.disposed) throw new SearError('History plugin has been released.');
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}
