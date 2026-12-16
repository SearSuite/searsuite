import {
  CutDocSelectionCommand,
  PasteDocClipboardCommand,
  ReadDocClipboardSelectionQuery,
} from '@searsuite/sear-assembly-doc';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Injectable } from '@searsuite/sear-foundation-di';
import { DocInputBindingRegistry } from '../../DocInputBindingRegistry';
import { DocView, type DocViewSetupContext } from '../../DocViewContracts';

/** Bridges native clipboard events to document queries and atomic semantic commands. */
@Injectable()
export class DocClipboardView extends DocView {
  public static readonly symbol = Symbol.for('DocClipboardView');
  #dispose: (() => void) | undefined;
  public constructor() {
    super(new PluginKey('DocClipboardView'));
  }
  public configure({ container, runtime }: DocViewSetupContext): void {
    if (!runtime.queries.has(ReadDocClipboardSelectionQuery) || !runtime.commands.has(PasteDocClipboardCommand)) return;
    const input = container.resolve<DocInputBindingRegistry>(DocInputBindingRegistry.symbol);
    this.#dispose = runtime.input.text.subscribeClipboard({
      onCopy: () =>
        input.hasEmbeddedInputOwner()
          ? null
          : runtime.queries.run(ReadDocClipboardSelectionQuery, undefined)?.data ?? null,
      onCut: () => {
        if (input.hasEmbeddedInputOwner()) return null;
        const capture = runtime.queries.run(ReadDocClipboardSelectionQuery, undefined);
        return capture
          ? {
              data: capture.data,
              commit: () => {
                runtime.commands.run(CutDocSelectionCommand, {
                  selection: capture.selection,
                  signature: capture.signature,
                });
              },
            }
          : null;
      },
      onPaste: (data) => {
        if (!input.hasEmbeddedInputOwner()) runtime.commands.run(PasteDocClipboardCommand, { data });
      },
    });
  }
  public destroyView(): void {
    this.#dispose?.();
    this.#dispose = undefined;
  }
}
