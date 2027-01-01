import {
  CopyDocSelectionCommand,
  CutDocSelectionCommand,
  PasteDocClipboardCommand,
  CaptureDocClipboardSelectionCommand,
  ReadDocPasteFormatQuery,
} from '@searsuite/sear-assembly-doc';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { UserInteractionService } from '@searsuite/sear-foundation-user-interaction';
import { Platform } from '@searsuite/sear-foundation-platform';
import { DocCommandEffectRegistry, type DocCommandBus } from '@searsuite/sear-assembly-commands';
import { ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import { equalDocSelectionState } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { type TextClipboardHandlers } from '@searsuite/sear-render-input';
import { DocInputBindingRegistry } from '../../DocInputBindingRegistry';
import { DocView, type DocViewRuntime, type DocViewSetupContext } from '../../DocViewContracts';

/** Document selections, including those projected by embedded views, share one command boundary. */
export function createDocSelectionClipboard(runtime: DocViewRuntime, currentOwner: () => unknown): Required<TextClipboardHandlers> {
  const capture = () => runtime.commands.has(CaptureDocClipboardSelectionCommand)
    ? runtime.commands.run(CaptureDocClipboardSelectionCommand, undefined).capture : null;
  return {
    accepts: () => true,
    onCopy: () => capture()?.data ?? null,
    onCut: () => {
      if (!runtime.commands.has(CutDocSelectionCommand)) return null;
      const selection = capture();
      if (!selection) return null;
      return {
        data: selection.data,
        commit: () => runtime.commands.run(CutDocSelectionCommand, {
          selection: selection.selection, signature: selection.signature,
        }),
      };
    },
    capturePasteFormat: () => {
      const type = runtime.queries.run(ReadDocPasteFormatQuery, undefined);
      if (!type) return undefined;
      const owner = currentOwner();
      const selection = runtime.queries.run(ReadDocSelectionQuery, undefined);
      return {
        type,
        isCurrent: () => owner === currentOwner() &&
          equalDocSelectionState(runtime.queries.run(ReadDocSelectionQuery, undefined), selection),
      };
    },
    onPaste: (data) => runtime.commands.run(PasteDocClipboardCommand, { data }),
  };
}

/** Bridges native clipboard events to document queries and atomic semantic commands. */
@Injectable()
export class DocClipboardView extends DocView {
  public static readonly symbol = Symbol.for('DocClipboardView');
  #dispose: (() => void) | undefined;
  #runtime: DocViewRuntime | undefined;
  public constructor() {
    super(new PluginKey('DocClipboardView'));
  }
  public configure({ container, runtime }: DocViewSetupContext): void {
    if (!runtime.commands.has(CaptureDocClipboardSelectionCommand) || !runtime.commands.has(PasteDocClipboardCommand)) return;
    this.#runtime = runtime;
    const input = container.resolve<DocInputBindingRegistry>(DocInputBindingRegistry.symbol);
    const selection = createDocSelectionClipboard(runtime, () => input.getEmbeddedInputOwner());
    const effects = container.resolve<DocCommandEffectRegistry>(DocCommandEffectRegistry.symbol);
    const disposeConflict = effects.register('paste-merge-conflict', () => {
      const platform = container.resolve<Platform>(Platform.symbol);
      const message = 'The pasted cells do not match the merged cells at the destination. Choose another range or unmerge the cells first.';
      if (!container.hasBinding(UserInteractionService.symbol)) return platform.warn(message);
      void container.resolve<UserInteractionService>(UserInteractionService.symbol).confirm({
        title: 'Cannot paste cells', message, confirmLabel: 'OK', cancelLabel: 'Close',
      }).catch(error => platform.warn('Clipboard feedback failed.', error));
    });
    const disposeClipboard = runtime.input.clipboard.register({ key: this.key.key, priority: 10, handlers: selection });
    this.#dispose = () => { disposeClipboard(); disposeConflict(); };
  }
  public registerCommands(commands: DocCommandBus): void {
    const runtime = this.#runtime;
    if (!runtime?.input.text.supportsProgrammaticCopy) return;
    commands.register(CopyDocSelectionCommand, () => ({
      id: CopyDocSelectionCommand.id,
      execute: () => ({
        pipeline: new Pipeline(CopyDocSelectionCommand.id)
          .addLocalAction(CopyDocSelectionCommand.id, () => runtime.input.text.requestCopy()),
      }),
    }));
  }
  public destroyView(): void {
    this.#runtime = undefined;
    this.#dispose?.();
    this.#dispose = undefined;
  }
}
