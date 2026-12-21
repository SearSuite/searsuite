import { type PluginManager } from '@searsuite/sear-assembly-plugin';
import { type Container, Scope } from '@searsuite/sear-foundation-di';

import {
  DefaultSheetClipboardCodec,
  SheetClipboardCodecSymbol,
  SheetClipboardDataSourceSymbol,
  SheetClipboardPlugin,
  SheetClipboardPasteModeSymbol,
  type SheetPasteMode,
} from '@searsuite/sear-plugin-clipboard';

import { DefaultSheetClipboardDataSource } from '../../DefaultSheetClipboardDataSource';
import { type EmbeddedSheetPluginContribution } from '../interaction/createEmbeddedSheetKernel';

/** Clipboard owner and its replaceable codec, shared by both Sheet compositions. */
export const SheetClipboardContribution: EmbeddedSheetPluginContribution = {
  symbol: SheetClipboardPlugin.symbol,
  registerServices({ container }) {
    container.register(SheetClipboardDataSourceSymbol, DefaultSheetClipboardDataSource, Scope.Singleton);
    if (!container.hasBinding(SheetClipboardCodecSymbol)) {
      container.register(SheetClipboardCodecSymbol, DefaultSheetClipboardCodec, Scope.Singleton);
    }
  },
  create(container) {
    return new SheetClipboardPlugin(
      container.resolve(SheetClipboardDataSourceSymbol),
      container.resolve(SheetClipboardCodecSymbol),
      container.hasBinding(SheetClipboardPasteModeSymbol) ? container.resolve<SheetPasteMode>(SheetClipboardPasteModeSymbol) : undefined,
    );
  },
};

/** Registers the shared clipboard owner in a standalone Sheet. */
export function registerSheetClipboardPlugin(container: Container, manager: PluginManager): void {
  SheetClipboardContribution.registerServices?.({ container });
  const plugin = SheetClipboardContribution.create(container);
  container.registerInstance(SheetClipboardContribution.symbol, plugin);
  manager.registerPlugin(plugin);
}
