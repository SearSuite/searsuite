import { SheetCommandBus } from '@searsuite/sear-assembly-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { ActionPlugin } from '../../presentation/ActionPlugin';
import { I18nPlugin } from '../../presentation/I18nPlugin';
import { registerHistoryActions } from '../../presentation/registerHistoryActions';
import { SheetHistoryStatusProvider, RedoSheetCommand, UndoSheetCommand } from '@searsuite/sear-plugin-history';
import { ViewExtensionBase } from '@searsuite/sear-render-event-engine';
import { ShortcutPlugin } from '@searsuite/sear-render-input';
import { type CellProperties } from '@searsuite/sear-render-registry';

/** Native shortcut bindings for the independent history command surface. */
@Injectable()
export class SheetHistoryKeyboardView extends ViewExtensionBase<unknown, CellProperties> {
  public static readonly symbol = Symbol.for('SheetHistoryKeyboardView');
  readonly #actions: ActionPlugin;
  readonly #language: I18nPlugin;
  readonly #history: SheetHistoryStatusProvider;
  readonly #keyboard: ShortcutPlugin;
  readonly #commands: SheetCommandBus;
  #dispose: (() => void) | undefined;

  public constructor(
    @Inject(ShortcutPlugin.symbol) keyboard: ShortcutPlugin,
    @Inject(SheetCommandBus.symbol) commands: SheetCommandBus,
    @Inject(ActionPlugin.symbol) actions: ActionPlugin,
    @Inject(I18nPlugin.symbol) language: I18nPlugin,
    @Inject(SheetHistoryStatusProvider.symbol) history: SheetHistoryStatusProvider,
  ) {
    super(new PluginKey('SheetHistoryKeyboardView'));
    this.#actions = actions;
    this.#language = language;
    this.#history = history;
    this.#keyboard = keyboard;
    this.#commands = commands;
  }

  public initializeView(): void {
    this.#dispose = registerHistoryActions(this.#actions, this.#keyboard, this.#language, {
      read: () => this.#history.getStatus(),
      undo: () => this.#commands.run(UndoSheetCommand, undefined),
      redo: () => this.#commands.run(RedoSheetCommand, undefined),
    });
  }

  public destroyView(): void {
    this.#dispose?.();
    this.#dispose = undefined;
  }
}
