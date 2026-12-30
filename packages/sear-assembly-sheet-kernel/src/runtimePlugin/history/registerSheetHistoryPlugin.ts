import { HistoryPlugin, registerPluginServices, type PluginManager } from '@searsuite/sear-assembly-plugin';
import type { Container } from '@searsuite/sear-foundation-di';
import { SheetHistoryPlugin, SheetHistoryStatusProvider } from '@searsuite/sear-plugin-history';

/** Registers editor-local history and its typed status provider. */
export function registerSheetHistoryPlugin(container: Container, manager: PluginManager): void {
  registerPluginServices(container, [HistoryPlugin, SheetHistoryPlugin], 'Sheet');
  const history = container.resolve<SheetHistoryPlugin>(SheetHistoryPlugin.symbol);
  container.registerInstance(SheetHistoryStatusProvider.symbol, history);
  manager.registerPlugin(history);
}
