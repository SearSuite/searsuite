import { DocCommandBus, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { SearError } from '@searsuite/sear-foundation-error';

import { Injectable } from '@searsuite/sear-foundation-di';
import { MoveDocCursorCommand, type MoveDocCursorInput } from '../commands/DocEditingCommands';
import { createDocCommand } from '../plugin/DocPluginCommandUtils';
import { DocPlugin, type DocPluginSetupContext, type DocPluginSetupRuntime } from '../plugin/DocPluginContracts';
import { DocNavigationPluginKey } from '../plugin/DocStatePluginKeys';
import { ReadDocNavigationSnapshotQuery, UpdateDocNavigationSnapshotCommand } from './DocNavigationCommands';

/** Owns semantic document navigation and focus commands. */
@Injectable()
export class DocNavigationPlugin extends DocPlugin<null> {
  public readonly repaint = false;
  public readonly reflow = false;
  /** DI token for resolving DocNavigationPlugin. */
  public static readonly symbol = Symbol.for('DocNavigationPlugin');

  #runtime: DocPluginSetupRuntime | null = null;

  public constructor() {
    super({ key: DocNavigationPluginKey, state: null });
  }
  public configure(context: DocPluginSetupContext): void {
    this.#runtime = context.runtime;
  }
  public onEditorDestroy(): void {
    this.#runtime = null;
  }
  public registerState() {
    return { key: this.key, state: null };
  }

  public apply(_state: null, _transaction: unknown): null {
    return null;
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(MoveDocCursorCommand, this.#createMoveDocCursorCommand.bind(this));
    commands.register(UpdateDocNavigationSnapshotCommand, (snapshot) =>
      createDocCommand(UpdateDocNavigationSnapshotCommand.id, undefined, [], () =>
        this.#requireRuntime().document.input.setLastSnapshot(snapshot),
      ),
    );
  }

  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadDocNavigationSnapshotQuery, () => this.#requireRuntime().document.input.getLastSnapshot());
  }

  #createMoveDocCursorCommand(input: MoveDocCursorInput) {
    const plugin = this;
    function createMoveDocCursorTransaction() {
      return plugin
        .#requireRuntime()
        .document.input.createArrowTransaction(input.direction, input.shiftKey ?? false, input);
    }
    return createDocCommand(MoveDocCursorCommand.id, createMoveDocCursorTransaction, [{ type: 'reset-caret-blink' }]);
  }

  #requireRuntime(): DocPluginSetupRuntime {
    if (!this.#runtime) throw new SearError('DocNavigationPlugin is not configured.');
    return this.#runtime;
  }
}
