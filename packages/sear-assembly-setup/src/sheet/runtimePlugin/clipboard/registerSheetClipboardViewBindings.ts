import { SheetView } from '../../SheetViewContracts';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';
import { type SearCoreSheet } from '@searsuite/sear-assembly-core';
import { type CellProperties } from '@searsuite/sear-render-registry';
import { SheetCommandBus, SheetQueryRegistry } from '@searsuite/sear-assembly-commands';

import { type Container } from '@searsuite/sear-foundation-di';

import { Platform } from '@searsuite/sear-foundation-platform';

import { SheetClipboard, SheetPasteMode } from '@searsuite/sear-plugin-clipboard';

import { KeyboardRouter, TextInput } from '@searsuite/sear-render-input';

import { createSheetClipboardActions } from './SheetClipboardActions';

/** Routes sheet clipboard shortcuts through the typed command bus and host adapter. */
export function registerSheetClipboardViewBindings(container: Container): void {
  const keyboard = container.resolve<KeyboardRouter>(KeyboardRouter.symbol);
  const commands = container.resolve<SheetCommandBus>(SheetCommandBus.symbol);
  const clipboard = container.resolve<SheetClipboard>(SheetClipboard.symbol);
  const platform = container.resolve<Platform>(Platform.symbol);
  const queries = container.resolve<SheetQueryRegistry>(SheetQueryRegistry.symbol);
  let active = true;
  const warn = (message: string, error: unknown): void => {
    if (active) platform.warn(message, error);
  };
  const actions = createSheetClipboardActions(commands, queries, undefined, () => active);
  let pendingTextCut: Promise<void> | null = null;
  container.resolve<TextInput>(TextInput.symbol).subscribe({
    onPaste: (text) => {
      if (!active || actions.isEditing()) return false;
      try {
        const completion = actions.paste({ plainText: text });
        void completion?.catch((error) => warn('Clipboard paste shortcut failed.', error));
      } catch (error) {
        warn('Clipboard paste shortcut failed.', error);
      }
      return true;
    },
  });
  const write = (cut: boolean): void => {
    if (!active) return;
    try {
      const captured = actions.capture(cut);
      if (!captured) return;
      const completion = clipboard.write(captured.payload).then(() => captured.commit?.()).catch((error) => {
        captured.cancel?.();
        warn('Clipboard write failed.', error);
      });
      if (captured.commit) pendingTextCut = completion;
    } catch (error) {
      warn('Clipboard capture failed.', error);
    }
  };
  const stopKeyboard = keyboard.subscribe({
    onCopy: () => write(false),
    onCut: () => write(true),
    onPaste: async (valuesOnly) => {
      if (!active) return;
      try {
        if (pendingTextCut) {
          await pendingTextCut;
          pendingTextCut = null;
        }
        if (!active) return;
        const payload = await clipboard.read();
        if (active && payload) await actions.paste(payload, valuesOnly ? SheetPasteMode.Values : SheetPasteMode.All);
      } catch (error) {
        warn('Clipboard paste shortcut failed.', error);
      }
    },
  });
  container.resolve<ViewExtensionRegistry<SearCoreSheet, CellProperties>>(ViewExtensionRegistry.symbol).register(
    new SheetClipboardBindingsView(() => {
      active = false;
      stopKeyboard?.();
    }),
  );
}

/** Owns the clipboard shortcut subscriptions of one visual Sheet session. */
class SheetClipboardBindingsView extends SheetView {
  readonly #dispose: () => void;
  constructor(dispose: () => void) {
    super(new PluginKey('SheetClipboardBindingsView'));
    this.#dispose = dispose;
  }
  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#dispose();
  }
}
