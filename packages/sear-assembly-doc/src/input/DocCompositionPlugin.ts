import { defineDocQuery, type DocCommandBus, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { createTransaction, type Transaction } from '@searsuite/sear-domain-transaction';
import { Injectable } from '@searsuite/sear-foundation-di';
import { defineStateObservation, type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import {
  ClearDocCompositionCommand,
  SetDocCompositionCommand,
  type SetDocCompositionInput,
} from '../commands/DocEditingCommands';
import { DocPlugin } from '../plugin/DocPluginContracts';

/** Transient logical IME state; measured glyphs and native input remain presentation-owned. */
export interface DocCompositionState {
  readonly text: string;
  readonly caretOffset: number;
}

export const ReadDocCompositionQuery = defineDocQuery<void, DocCompositionState>('doc.composition.read');
export const DocCompositionObservation = defineStateObservation<DocCompositionState>('doc.composition');
const CompositionMeta = 'doc.composition.state';
const compositionKey = new PluginKey('DocComposition');

/** Owns logical composition for both Headless and visual document hosts. */
@Injectable()
export class DocCompositionPlugin extends DocPlugin<DocCompositionState> {
  public readonly repaint = false;
  public readonly reflow = false;
  public static readonly symbol = Symbol.for('DocCompositionPlugin');
  readonly #listeners = new Set<(state: DocCompositionState) => void>();

  public constructor() {
    super({ key: compositionKey, state: { text: '', caretOffset: 0 } });
  }
  public registerState() {
    return { key: this.key, state: this.getState(), dataEngine: { enabled: false } };
  }
  public apply(state: DocCompositionState, transaction: Transaction): DocCompositionState | null {
    if (transaction.pluginKey !== this.key) return null;
    return transaction.getMeta<DocCompositionState>(CompositionMeta) ?? state;
  }
  public registerCommands(commands: DocCommandBus): void {
    commands.register(SetDocCompositionCommand, (input) => this.#createCommand(SetDocCompositionCommand.id, input));
    commands.register(ClearDocCompositionCommand, () =>
      this.#createCommand(ClearDocCompositionCommand.id, { text: '', caretOffset: 0 }),
    );
  }
  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadDocCompositionQuery, () => this.getState());
  }
  public registerObservations(observations: ObservationRegistry): void {
    observations.register(DocCompositionObservation, {
      getSnapshot: () => this.getState(),
      subscribe: (listener) => {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
      },
    });
  }
  public onTransactionCommitted(transaction: Transaction): void {
    if (transaction.pluginKey !== this.key) return;
    for (const listener of this.#listeners) listener(this.getState());
  }
  public onEditorDestroy(): void {
    this.#listeners.clear();
  }
  #createCommand(id: string, input: SetDocCompositionInput) {
    return {
      id,
      execute: () => {
        const transaction = createTransaction(this.key);
        transaction.setMeta(CompositionMeta, {
          text: input.text,
          caretOffset: Math.max(0, Math.min(input.text.length, input.caretOffset)),
        });
        return { pipeline: new Pipeline(id).addTransaction(id, transaction) };
      },
    };
  }
}
