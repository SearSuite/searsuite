import { selectTextUnitCommand } from '@searsuite/sear-domain-commands';
import { DocCommandBus } from '@searsuite/sear-assembly-commands';
import {
  SessionStateRestorePhase,
  defineSessionState,
  type SessionStateRegistry,
} from '@searsuite/sear-assembly-plugin';
import { type DocSelection } from '@searsuite/sear-domain-doc';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { defineStateObservation, type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import {
  SelectAllDocCommand,
  SelectDocTextUnitCommand,
  SetDocSelectionCommand,
  type SetDocSelectionInput,
} from '../commands/DocEditingCommands';
import { DocEditingStatePlugin } from '../input/DocEditingStatePlugin';
import { createDocCommand } from '../plugin/DocPluginCommandUtils';
import { DocPlugin, type DocPluginSetupContext, type DocPluginSetupRuntime } from '../plugin/DocPluginContracts';
import { DocSelectionPluginKey } from '../plugin/DocStatePluginKeys';

/** Stable identity for local document selection retained during remounts. */
export const DocSelectionSessionStateDefinition = defineSessionState<DocSelection>('doc.selection');

/** Current document selection exposed as an editor-local typed observation. */
export const DocSelectionObservation = defineStateObservation<DocSelection>('doc.selection');

/** Owns document selection commands, select-all shortcut, and pointer drag selection. */
@Injectable()
export class SelectionPlugin extends DocPlugin<null> {
  public readonly repaint = false;
  public readonly reflow = false;
  readonly #input: DocEditingStatePlugin;

  /** DI token for resolving SelectionPlugin. */
  public static readonly symbol = Symbol.for('SelectionPlugin');

  #runtime: DocPluginSetupRuntime | null = null;

  public constructor(
    @Inject(DocEditingStatePlugin.symbol)
    input: DocEditingStatePlugin,
  ) {
    super({ key: DocSelectionPluginKey, state: null });
    this.#input = input;
  }

  /** Registers the host-facing selection observation. */
  public registerObservations(observations: ObservationRegistry): void {
    observations.register(DocSelectionObservation, {
      getSnapshot: () => cloneSelection(this.#input.session.docSelection),
      subscribe: (listener) =>
        this.#input.subscribeSelection(() => listener(cloneSelection(this.#input.session.docSelection))),
    });
  }

  /** Registers selection-owned local remount state. */
  public registerSessionState(registry: SessionStateRegistry): void {
    registry.register(DocSelectionSessionStateDefinition, {
      restorePhase: SessionStateRestorePhase.BeforeInitialize,
      capture: () => cloneSelection(this.#input.session.docSelection),
      restore: (selection) => this.#input.restoreSelection(selection),
    });
  }

  public registerState() {
    return { key: this.key, state: null };
  }

  public apply(_state: null, _transaction: unknown): null {
    return null;
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(SelectDocTextUnitCommand, (input) =>
      createDocCommand(
        SelectDocTextUnitCommand.id,
        () =>
          this.#requireRuntime().document.input.createTransaction(
            selectTextUnitCommand(input.position, input.granularity),
          ),
        [{ type: 'reset-caret-blink' }],
      ),
    );
    commands.register(SelectAllDocCommand, this.#createSelectAllDocCommand.bind(this));
    commands.register(SetDocSelectionCommand, this.#createSetDocSelectionCommand.bind(this));
  }

  #createSelectAllDocCommand() {
    const plugin = this;
    function createSelectAllDocTransaction() {
      return plugin.#requireRuntime().document.input.createSelectAllTransaction();
    }
    return createDocCommand(SelectAllDocCommand.id, createSelectAllDocTransaction, [{ type: 'reset-caret-blink' }]);
  }

  #createSetDocSelectionCommand(input: SetDocSelectionInput) {
    const plugin = this;
    function createSetDocSelectionTransaction() {
      return plugin.#requireRuntime().document.input.createTransaction(function applySetDocSelectionTransaction(tr) {
        return tr.setSelection(input.selection);
      });
    }
    return createDocCommand(SetDocSelectionCommand.id, createSetDocSelectionTransaction, [
      { type: 'reset-caret-blink' },
    ]);
  }

  public configure(context: DocPluginSetupContext): void {
    this.#runtime = context.runtime;
  }
  public onEditorDestroy(): void {
    this.assertRuntimeWriteAllowed();
    this.#runtime = null;
  }
  #requireRuntime(): DocPluginSetupRuntime {
    if (!this.#runtime) throw new SearError('SelectionPlugin is not configured.');
    return this.#runtime;
  }
}

function cloneSelection(selection: DocSelection): DocSelection {
  return {
    anchor: { ...selection.anchor, path: [...selection.anchor.path] },
    head: { ...selection.head, path: [...selection.head.path] },
  };
}
