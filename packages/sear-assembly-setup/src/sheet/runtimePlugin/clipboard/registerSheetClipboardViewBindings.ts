import { SheetView } from '../../SheetViewContracts';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';
import { type SearCoreSheet } from '@searsuite/sear-assembly-core';
import { type CellProperties } from '@searsuite/sear-render-registry';
import { SheetCommandBus, SheetQueryRegistry } from '@searsuite/sear-assembly-commands';

import { type Container } from '@searsuite/sear-foundation-di';

import { Platform } from '@searsuite/sear-foundation-platform';

import { UserInteractionService } from '@searsuite/sear-foundation-user-interaction';
import { SheetClipboardError, SheetClipboardErrorCode, SheetClipboard, SheetPasteMode, SheetClipboardCutSession, CancelCutRangeCommand } from '@searsuite/sear-plugin-clipboard';

import { createSheetTextClipboardHandlers } from './createSheetTextClipboardHandlers';
import { SheetCellEditScope } from '@searsuite/sear-render';
import { ClipboardPlugin, ShortcutPlugin } from '@searsuite/sear-render-input';

import { createSheetClipboardActions } from './SheetClipboardActions';

/** Routes sheet clipboard shortcuts through the typed command bus and host adapter. */
export function registerSheetClipboardViewBindings(container: Container): void {
  const plugin = container.resolve<ClipboardPlugin>(ClipboardPlugin.symbol);
  const commands = container.resolve<SheetCommandBus>(SheetCommandBus.symbol);
  const clipboard = container.resolve<SheetClipboard>(SheetClipboard.symbol);
  const platform = container.resolve<Platform>(Platform.symbol);
  const queries = container.resolve<SheetQueryRegistry>(SheetQueryRegistry.symbol);
  const cutSession = container.resolve<SheetClipboardCutSession>(SheetClipboardCutSession.symbol);
  const releaseCancel = container.resolve<ShortcutPlugin>(ShortcutPlugin.symbol).bind('sheet.clipboard.cancel', 15, {
    onEscape: () => {
      if (!cutSession.getPending() || !commands.has(CancelCutRangeCommand)) return false;
      commands.run(CancelCutRangeCommand, undefined);
      return true;
    },
  });
  let active = true;
  const warn = (message: string, error: unknown): void => {
    if (active) platform.warn(message, error);
  };
  const reportError = (action: 'cut' | 'paste', error: unknown): void => {
    if (!active) return;
    if (error instanceof SheetClipboardError && error.code === SheetClipboardErrorCode.InputRejected &&
        container.hasBinding(UserInteractionService.symbol)) {
      const service = container.resolve<UserInteractionService>(UserInteractionService.symbol);
      void service.confirm({
        title: 'Cannot ' + action + ' cells', message: error.message, confirmLabel: 'OK', cancelLabel: 'Close',
      }).catch((reason) => warn('Clipboard feedback failed.', reason));
    } else warn('Clipboard ' + action + ' failed.', error);
  };
  const actions = createSheetClipboardActions(commands, queries, undefined, () => active);
  let pendingTextCut: Promise<void> | null = null;
  const write = (cut: boolean, isCurrent: () => boolean): void => {
    if (!active) return;
    let captured: ReturnType<typeof actions.capture> = null;
    try {
      captured = actions.capture(cut);
      if (!captured) return;
      const completion = clipboard.write(captured.payload).then(() => {
        if (isCurrent()) captured?.commit?.();
        else captured?.cancel?.();
      }).catch((error) => {
        captured?.cancel?.();
        warn('Clipboard write failed.', error);
      });
      if (captured.commit) pendingTextCut = completion;
    } catch (error) {
      captured?.cancel?.();
      if (cut && error instanceof SheetClipboardError) reportError('cut', error);
      else warn('Clipboard capture failed.', error);
    }
  };
  const shortcuts = {
    onCopy: (isCurrent: () => boolean) => write(false, isCurrent),
    onCut: (isCurrent: () => boolean) => write(true, isCurrent),
    onPaste: async (valuesOnly: boolean, isCurrent: () => boolean, onError?: (error: unknown) => void) => {
      if (!active) return;
      try {
        if (pendingTextCut) {
          await pendingTextCut;
          pendingTextCut = null;
        }
        if (!active || !isCurrent()) return;
        const payload = await clipboard.read();
        if (active && isCurrent() && payload)
          await actions.paste(payload, valuesOnly ? SheetPasteMode.Values : SheetPasteMode.All, isCurrent);
      } catch (error) {
        if (onError) onError(error);
        else reportError('paste', error);
      }
    },
  };
  const handlers = createSheetTextClipboardHandlers(
    actions, platform, () => {}, error => reportError('cut', error), error => reportError('paste', error),
  );
  const releaseGrid = plugin.register({ key: 'sheet.grid', priority: 10, handlers, shortcuts });
  const releaseEditor = plugin.register({ key: 'sheet.edit', scope: SheetCellEditScope, priority: 100, handlers, shortcuts });
  container.resolve<ViewExtensionRegistry<SearCoreSheet, CellProperties>>(ViewExtensionRegistry.symbol).register(
    new SheetClipboardBindingsView(() => {
      active = false;
      releaseCancel();
      releaseEditor();
      releaseGrid();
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
