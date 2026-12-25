import {
  CopyDocSelectionCommand,
  CutDocSelectionCommand,
  PasteDocClipboardCommand,
  CaptureDocClipboardSelectionCommand,
  ReadDocPasteFormatQuery,
} from '@searsuite/sear-assembly-doc';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { type DocCommandBus } from '@searsuite/sear-assembly-commands';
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
    const handlers = () => {
      const owner = input.getEmbeddedInputOwner();
      return owner ? owner.clipboard : selection;
    };
    this.#dispose = runtime.input.text.subscribeClipboard({
      onCopy: () => handlers()?.onCopy?.() ?? null,
      onCut: () => handlers()?.onCut?.() ?? null,
      capturePasteFormat: () => handlers()?.capturePasteFormat?.(),
      onPaste: (data) => handlers()?.onPaste?.(data),
    });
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
