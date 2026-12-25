import { Injectable } from '@searsuite/sear-foundation-di';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import {
  createBuiltinRichTextRunRenderContributions,
  type RichTextRunRenderRegistry,
} from '@searsuite/sear-render-node';
import {
  ToggleDocBoldCommand,
  ToggleDocItalicCommand,
  ToggleDocUnderlineCommand,
  ToggleDocStrikethroughCommand,
  SplitDocParagraphCommand,
  UndoDocCommand,
  RedoDocCommand,
} from '@searsuite/sear-assembly-doc';
import { DocView, type DocKeyboardHandlerRegistrationContext, type DocViewSetupContext, type DocViewRuntime } from '../../DocViewContracts';
import { dispatchTextBlockShortcut } from './dispatchTextBlockShortcut';

@Injectable()
export class DocTextStyleView extends DocView {
  public static readonly symbol = Symbol.for('DocTextStyleView');
  #runtime?: DocViewRuntime;
  public configure({ runtime }: DocViewSetupContext): void {
    this.#runtime = runtime;
  }
  public constructor() {
    super(new PluginKey('DocTextStyleView'));
  }
  public registerInlineStyleRenderers(registry: RichTextRunRenderRegistry): void {
    createBuiltinRichTextRunRenderContributions().forEach((contribution) => registry.register(contribution));
  }
  public registerKeyboardHandlers({ bindings, commands }: DocKeyboardHandlerRegistrationContext): void {
    const run = (command: typeof ToggleDocBoldCommand) => () => {
      if (commands.has(command)) commands.run(command, undefined);
    };
    bindings.registerKeyboardHandlers({
      onTextBlockShortcut: (shortcut) => this.#runtime ? dispatchTextBlockShortcut(this.#runtime, shortcut) : false,
      onToggleBold: run(ToggleDocBoldCommand),
      onToggleItalic: run(ToggleDocItalicCommand),
      onToggleUnderline: run(ToggleDocUnderlineCommand),
      onToggleStrikethrough: run(ToggleDocStrikethroughCommand),
      onEnter: run(SplitDocParagraphCommand),
      onUndo: run(UndoDocCommand),
      onRedo: run(RedoDocCommand),
    });
  }
}
