import { DocCommandBus } from '@searsuite/sear-assembly-commands';
import { SessionStateRegistry, SessionStateRestorePhase, defineSessionState } from '@searsuite/sear-assembly-plugin';
import {
  cloneDocSelectionState, captureDocSelectionState, DocSelectionPointType, DocSelectionType, DocSelectionUpdateMode, emptyDocSelectionState,
  resolveDocSelectionGesture, type BaseDocSelection, type DocSelectionPoint, type DocSelectionState,
} from '@searsuite/sear-domain-doc';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { defineStateObservation, ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { selectTextUnitCommand } from '@searsuite/sear-domain-commands';
import {
  AddDocSelectionCommand, ClearDocSelectionCommand, ExtendDocSelectionCommand, RemoveDocSelectionCommand,
  SelectAllDocCommand, SelectDocSelectionGroupCommand, SelectDocTextUnitCommand, SetDocSelectionCommand,
  ToggleDocSelectionCommand, UpdateDocSelectionGestureCommand,
} from '../commands/DocEditingCommands';
import { DocEditingStatePlugin } from '../input/DocEditingStatePlugin';
import { createDocCommand } from '../plugin/DocPluginCommandUtils';
import { DocPlugin, type DocPluginSetupContext, type DocPluginSetupRuntime } from '../plugin/DocPluginContracts';
import { DocSelectionPluginKey } from '../plugin/DocStatePluginKeys';

/** Complete local selection collection retained during remounts. */
export const DocSelectionSessionStateDefinition = defineSessionState<DocSelectionState>('doc.selection');

/** Publishes the editor-owned selection state after a command commits. */
export const DocSelectionObservation = defineStateObservation<DocSelectionState>('doc.selection');

/** Owns logical selection intents; the editing-state transaction owns the committed collection. */
@Injectable()
export class SelectionPlugin extends DocPlugin<null> {
  public readonly repaint = false;
  public readonly reflow = false;
  public static readonly symbol = Symbol.for('SelectionPlugin');
  #runtime: DocPluginSetupRuntime | null = null;

  public constructor(@Inject(DocEditingStatePlugin.symbol) private readonly input: DocEditingStatePlugin) {
    super({ key: DocSelectionPluginKey, state: null });
  }

  public registerObservations(observations: ObservationRegistry): void {
    observations.register(DocSelectionObservation, {
      getSnapshot: () => cloneDocSelectionState(this.input.session.docSelection),
      subscribe: (listener) => this.input.subscribeSelection(() => listener(cloneDocSelectionState(this.input.session.docSelection))),
    });
  }

  public registerSessionState(registry: SessionStateRegistry): void {
    registry.register(DocSelectionSessionStateDefinition, {
      restorePhase: SessionStateRestorePhase.BeforeInitialize,
      capture: () => captureDocSelectionState(this.input.session.docSelection),
      restore: (selection) => this.input.restoreSelection(selection),
    });
  }

  public registerState() { return { key: this.key, state: null }; }
  public apply(_state: null, _transaction: unknown): null { return null; }

  public registerCommands(commands: DocCommandBus): void {
    const apply = (id: string, plan: () => DocSelectionState) => createDocCommand(id,
      () => this.input.createTransaction((tr) => tr.setSelection(plan()).setMeta('selectionOnly', true)),
      [{ type: 'reset-caret-blink' }]);
    commands.register(SetDocSelectionCommand, ({ selection }) => apply(SetDocSelectionCommand.id, () => selection));
    commands.register(UpdateDocSelectionGestureCommand, ({ anchor, head, mode }) =>
      apply(UpdateDocSelectionGestureCommand.id, () => this.#gesture(anchor, head, mode)));
    commands.register(ExtendDocSelectionCommand, ({ head }) => apply(ExtendDocSelectionCommand.id, () =>
      this.#gesture(this.input.session.docSelection.primary?.anchor ?? head, head, DocSelectionUpdateMode.Extend)));
    commands.register(SelectDocSelectionGroupCommand, ({ selections, anchor, head, mode }) =>
      apply(SelectDocSelectionGroupCommand.id, () => this.#group(selections, anchor, head, mode)));
    commands.register(AddDocSelectionCommand, ({ selections, anchor, head }) =>
      apply(AddDocSelectionCommand.id, () => this.#group(selections, anchor, head, DocSelectionUpdateMode.Add)));
    commands.register(RemoveDocSelectionCommand, ({ groupId }) => apply(RemoveDocSelectionCommand.id, () => this.#remove(groupId)));
    commands.register(ToggleDocSelectionCommand, ({ selections, anchor, head }) => apply(ToggleDocSelectionCommand.id, () => {
      const proposed = JSON.stringify(selections.map(({ id: _id, groupId: _group, ...range }) => range));
      const state = this.input.session.docSelection;
      const groups = new Set(state.selections.map((item) => item.groupId));
      for (const groupId of groups) {
        const existing = state.selections.filter((item) => item.groupId === groupId);
        if (JSON.stringify(existing.map(({ id: _id, groupId: _group, ...range }) => range)) === proposed)
          return this.#remove(groupId);
      }
      return this.#group(selections, anchor, head, DocSelectionUpdateMode.Add);
    }));
    commands.register(ClearDocSelectionCommand, () => apply(ClearDocSelectionCommand.id, emptyDocSelectionState));
    commands.register(SelectAllDocCommand, () => apply(SelectAllDocCommand.id, () => {
      const scoped = this.input.selectionRegistry.selectAll(this.input.session.docSelection, this.#context());
      if (scoped) return scoped;
      const count = this.input.session.pendingDoc.length;
      const anchor = { type: DocSelectionPointType.Boundary as const, path: [], offset: 0 };
      const head = { type: DocSelectionPointType.Boundary as const, path: [], offset: count };
      return this.#gesture(anchor, head, DocSelectionUpdateMode.Replace);
    }));
    commands.register(SelectDocTextUnitCommand, (data) => createDocCommand(SelectDocTextUnitCommand.id,
      () => this.input.createTransaction(selectTextUnitCommand(data.position, data.granularity)), [{ type: 'reset-caret-blink' }]));
  }

  #context() {
    if (!this.#runtime) throw new SearError('SelectionPlugin is not configured.');
    return { document: this.input.session.pendingDoc, nodes: this.#runtime.document.nodes };
  }

  #gesture(anchor: DocSelectionPoint, head: DocSelectionPoint, mode: DocSelectionUpdateMode): DocSelectionState {
    const items = resolveDocSelectionGesture(anchor, head, this.input.selectionRegistry, this.#context());
    if (items.length === 1 && items[0].type !== DocSelectionType.Text) {
      const bounds = this.input.selectionRegistry.bounds(items[0]);
      return this.#group(items, bounds.anchor, bounds.head, mode);
    }
    return this.#group(items, anchor, head, mode);
  }

  #group(items: readonly BaseDocSelection[], anchor: DocSelectionPoint, head: DocSelectionPoint, mode: DocSelectionUpdateMode): DocSelectionState {
    return this.input.selectionRegistry.selectGroup(this.input.session.docSelection, items, anchor, head, mode, this.#context());
  }

  #remove(groupId: string): DocSelectionState {
    const state = this.input.session.docSelection;
    return this.input.selectionRegistry.withPrimary(state.selections.filter((item) => item.groupId !== groupId), state.primary);
  }

  public configure(context: DocPluginSetupContext): void { this.#runtime = context.runtime; }
  public onEditorDestroy(): void { this.assertRuntimeWriteAllowed(); this.#runtime = null; }
}
