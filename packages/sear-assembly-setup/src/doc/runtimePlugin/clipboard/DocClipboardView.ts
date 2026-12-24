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
import { DocInputBindingRegistry } from '../../DocInputBindingRegistry';
import { DocView, type DocViewRuntime, type DocViewSetupContext } from '../../DocViewContracts';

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
    this.#dispose = runtime.input.text.subscribeClipboard({
      onCopy: () => {
        const owner = input.getEmbeddedInputOwner();
        return owner
          ? owner.clipboard?.onCopy?.() ?? null
          : runtime.commands.run(CaptureDocClipboardSelectionCommand, undefined).capture?.data ?? null;
      },
      onCut: () => {
        const owner = input.getEmbeddedInputOwner();
        if (owner) return owner.clipboard?.onCut?.() ?? null;
        const capture = runtime.commands.run(CaptureDocClipboardSelectionCommand, undefined).capture;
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
      capturePasteFormat: () => {
        const owner = input.getEmbeddedInputOwner();
        if (owner) return owner.clipboard?.capturePasteFormat?.();
        const type = runtime.queries.run(ReadDocPasteFormatQuery, undefined);
        if (!type) return undefined;
        const selection = runtime.queries.run(ReadDocSelectionQuery, undefined);
        return {
          type,
          isCurrent: () => !input.getEmbeddedInputOwner() &&
            equalDocSelectionState(runtime.queries.run(ReadDocSelectionQuery, undefined), selection),
        };
      },
      onPaste: (data) => {
        const owner = input.getEmbeddedInputOwner();
        if (owner) owner.clipboard?.onPaste?.(data);
        else runtime.commands.run(PasteDocClipboardCommand, { data });
      },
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
