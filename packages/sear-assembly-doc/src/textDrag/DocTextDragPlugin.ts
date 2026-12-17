import { type DocCommandBus, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { insertDocFragmentCommand, moveDocFragmentCommand } from '@searsuite/sear-domain-commands';
import { compareCursor, isCollapsed, normalizeSelection } from '@searsuite/sear-domain-doc';
import { createTransaction, type Transaction } from '@searsuite/sear-domain-transaction';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { readDocClipboardSelection } from '../clipboard/readDocClipboardSelection';
import { DocEditingStatePlugin } from '../input/DocEditingStatePlugin';
import { DocPlugin, type DocPluginSetupContext, type DocPluginSetupRuntime } from '../plugin/DocPluginContracts';
import { createDocCommand } from '../plugin/DocPluginCommandUtils';

import { idle, type DragState } from './DocTextDragState';
import {
  ReadDocTextDragQuery,
  DocTextDragObservation,
  BeginDocTextDragCommand,
  UpdateDocTextDragCommand,
  EndDocTextDragCommand,
  CancelDocTextDragCommand,
  MoveDocTextSelectionCommand,
  type DocTextDragProjection,
} from './DocTextDragContracts';

const dragKey = new PluginKey('DocTextDrag');
const dragMeta = 'doc.textDrag.state';

/** Optional owner for captured text transfers and command-staged drag sessions. */
@Injectable()
export class DocTextDragPlugin extends DocPlugin<DragState> {
  public readonly repaint = true;
  public readonly reflow = true;
  public static readonly symbol = Symbol.for('DocTextDragPlugin');
  #runtime: DocPluginSetupRuntime | null = null;
  readonly #listeners = new Set<(state: DocTextDragProjection) => void>();
  public constructor() {
    super({ key: dragKey, state: idle });
  }
  public registerState() {
    return { key: this.key, state: this.getState(), dataEngine: { enabled: false } };
  }
  public configure(context: DocPluginSetupContext): void {
    this.#runtime = context.runtime;
  }
  public apply(state: DragState, transaction: Transaction): DragState | null {
    if (transaction.pluginKey?.key === dragKey.key) return transaction.getMeta<DragState>(dragMeta) ?? state;
    if (state.active && transaction.pluginKey?.key === DocEditingStatePlugin.pluginKey.key) return idle;
    return null;
  }
  #projection(): DocTextDragProjection {
    const { active, dragging, target, operation } = this.getState();
    return { active, dragging, target, operation };
  }
  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadDocTextDragQuery, () => this.#projection());
  }
  public registerObservations(observations: ObservationRegistry): void {
    observations.register(DocTextDragObservation, {
      getSnapshot: () => this.#projection(),
      subscribe: (listener) => {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
      },
    });
  }
  public onTransactionCommitted(transaction: Transaction): void {
    if (transaction.pluginKey?.key !== dragKey.key && transaction.pluginKey?.key !== DocEditingStatePlugin.pluginKey.key)
      return;
    for (const listener of this.#listeners) listener(this.#projection());
  }
  public onEditorDestroy(): void {
    this.#listeners.clear();
    this.#runtime = null;
  }
  #requireRuntime(): DocPluginSetupRuntime {
    if (!this.#runtime) throw new SearError('DocTextDragPlugin is not configured.');
    return this.#runtime;
  }
  #capture() {
    const { input, nodes } = this.#requireRuntime().document;
    return readDocClipboardSelection(input.session.pendingDoc, input.session.docSelection, nodes);
  }
  #stateTransaction(state: DragState): Transaction {
    const transaction = createTransaction(this.key);
    transaction.setMeta(dragMeta, state);
    return transaction;
  }
  public registerCommands(commands: DocCommandBus): void {
    commands.register(BeginDocTextDragCommand, ({ position, pointer, operation = 'move' }) =>
      createDocCommand(BeginDocTextDragCommand.id, () => {
        const selection = this.#requireRuntime().document.input.session.docSelection;
        if (isCollapsed(selection)) return this.#stateTransaction(idle);
        const { start, end } = normalizeSelection(selection);
        return this.#stateTransaction(
          compareCursor(position, start) >= 0 && compareCursor(position, end) < 0
            ? { active: true, dragging: false, target: null, selection, position, origin: pointer, operation }
            : idle,
        );
      }),
    );
    commands.register(UpdateDocTextDragCommand, ({ target, pointer, operation }) =>
      createDocCommand(UpdateDocTextDragCommand.id, () => {
        const state = this.getState();
        if (!state.active || !state.origin) return this.#stateTransaction(idle);
        const dragging = state.dragging || Math.hypot(pointer.x - state.origin.x, pointer.y - state.origin.y) >= 4;
        const source = state.source ?? (dragging ? this.#capture() : null);
        if (dragging && !source) return this.#stateTransaction(idle);
        return this.#stateTransaction({ ...state, dragging, target, operation: operation ?? state.operation, ...(source ? { source } : {}) });
      }),
    );
    commands.register(CancelDocTextDragCommand, () =>
      createDocCommand(CancelDocTextDragCommand.id, () => this.#stateTransaction(idle)),
    );
    commands.register(MoveDocTextSelectionCommand, ({ target }) =>
      createDocCommand(
        MoveDocTextSelectionCommand.id,
        () => {
          const capture = this.#capture();
          return this.#requireRuntime().document.input.createTransaction((transaction, state) =>
            capture
              ? moveDocFragmentCommand(capture.selection, capture.fragment, target)(transaction, state)
              : transaction,
          );
        },
        [{ type: 'reset-caret-blink' }],
      ),
    );
    commands.register(EndDocTextDragCommand, () => ({
      id: EndDocTextDragCommand.id,
      execute: () => {
        const state = this.getState(),
          runtime = this.#requireRuntime();
        const pipeline = new Pipeline(EndDocTextDragCommand.id);
        if (state.active) {
          const capture = state.dragging ? this.#capture() : null;
          if (!state.dragging && state.position) {
            pipeline.addTransaction(
              'place-caret',
              runtime.document.input.createTransaction((transaction) =>
                transaction.setSelection({ anchor: state.position!, head: state.position! }),
              ),
            );
          } else if (capture && capture.signature === state.source?.signature) {
            pipeline.addTransaction(
              state.operation === 'copy' ? 'copy-text' : 'move-text',
              runtime.document.input.createTransaction((transaction, context) => {
                if (state.dragging && state.target) {
                  if (state.operation === 'copy')
                    return insertDocFragmentCommand(capture.fragment)(transaction, {
                      ...context,
                      docSelection: { anchor: state.target, head: state.target },
                    });
                  return moveDocFragmentCommand(
                    capture.selection,
                    capture.fragment,
                    state.target,
                  )(transaction, context);
                }
                return state.position
                  ? transaction.setSelection({ anchor: state.position, head: state.position })
                  : transaction;
              }),
            );
          }
        }
        pipeline.addTransaction('end-drag', this.#stateTransaction(idle));
        return { pipeline, effects: [{ type: 'reset-caret-blink' as const }] };
      },
    }));
  }
}
