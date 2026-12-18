import { type Container } from '@searsuite/sear-foundation-di';
import { ConfigEngine } from '@searsuite/sear-assembly-config';
import { SheetCellStyleRegistry } from '@searsuite/sear-domain-cell-types';
import { SheetFormatTransferRegistry, SheetClipboardTransferRegistry, SheetRangeMoveRegistry, SheetRangeReorderRegistry, SheetStructureMoveRegistry, type Plugin } from '@searsuite/sear-assembly-plugin';
import { SheetCommandBus, SheetQueryRegistry, ReadSheetCellStyleQuery, registerSheetPluginCellStyles, registerSheetPluginObservations } from '@searsuite/sear-assembly-commands';
import { ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { registerSheetKernelCommandContributions } from './SheetKernelLifecycle';
import { registerSheetFormatTransfers } from './runtimePlugin/formatPainter/registerSheetFormatPainterPlugin';
import { registerSheetClipboardTransfers } from './registerSheetClipboardTransfers';
import { registerSheetRangeMoves } from './registerSheetRangeMoves';
import { registerSheetRangeReorders } from './registerSheetRangeReorders';
import { registerSheetStructureMoves } from './registerSheetStructureMoves';

/** Installs common state-owner contributions for any Sheet composition. */
export function registerSheetOwnerContributions(container: Container, plugins: readonly Plugin<unknown>[]): void {
  const commands = container.resolve<SheetCommandBus>(SheetCommandBus.symbol);
  const queries = container.resolve<SheetQueryRegistry>(SheetQueryRegistry.symbol);
  const observations = container.resolve<ObservationRegistry>(ObservationRegistry.symbol);
  const styles = container.resolve<SheetCellStyleRegistry>(SheetCellStyleRegistry.symbol),
    config = container.resolve<ConfigEngine>(ConfigEngine.symbol);
  registerSheetPluginCellStyles(plugins, styles, {
    read: () => ({
      horizontalAlign: config.getDefaultConfig().defaultCellAlign,
      verticalAlign: config.getDefaultConfig().defaultCellVerticalAlign,
    }),
  });
  queries.register(ReadSheetCellStyleQuery, ([row, column]) => styles.read(row, column));
  registerSheetFormatTransfers(
    plugins,
    container.resolve<SheetFormatTransferRegistry>(SheetFormatTransferRegistry.symbol),
  );
  registerSheetClipboardTransfers(
    plugins,
    container.resolve<SheetClipboardTransferRegistry>(SheetClipboardTransferRegistry.symbol),
  );
  const ranges = container.resolve<SheetRangeMoveRegistry>(SheetRangeMoveRegistry.symbol),
    reorders = container.resolve<SheetRangeReorderRegistry>(SheetRangeReorderRegistry.symbol),
    structure = container.resolve<SheetStructureMoveRegistry>(SheetStructureMoveRegistry.symbol);
  registerSheetRangeMoves(plugins, ranges);
  registerSheetRangeReorders(plugins, reorders);
  registerSheetStructureMoves(plugins, structure);
  registerSheetKernelCommandContributions(plugins, commands, queries);
  registerSheetPluginObservations(plugins, observations);
}
