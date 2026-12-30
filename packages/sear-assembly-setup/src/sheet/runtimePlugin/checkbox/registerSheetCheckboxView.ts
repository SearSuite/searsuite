import { ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';

import { SheetCheckboxView, type SheetPointerPosition } from '@searsuite/sear-render';

import { SheetRenderCoordinatorManager, type CellProperties } from '@searsuite/sear-render-registry';

import { type Container } from '@searsuite/sear-foundation-di';

import { CellTypeCatalog } from '@searsuite/sear-domain-cell';

import { SheetCommandBus, SheetQueryRegistry } from '@searsuite/sear-assembly-commands';

import { CommitCellEditCommand, IsCellEditingQuery } from '@searsuite/sear-plugin-cell-editor';

import { CursorPlugin, PointerPlugin } from '@searsuite/sear-render-cursor';
/** Attaches the checkbox presentation to its existing business contribution. */
export function registerSheetCheckboxView(container: Container): void {
  const commands = container.resolve<SheetCommandBus>(SheetCommandBus.symbol),
    queries = container.resolve<SheetQueryRegistry>(SheetQueryRegistry.symbol);
  container.resolve<ViewExtensionRegistry<unknown, CellProperties>>(ViewExtensionRegistry.symbol).register(
    new SheetCheckboxView({
      commands,
      pointer: container.resolve<PointerPlugin<SheetPointerPosition>>(PointerPlugin.symbol),
      cursor: container.resolve<CursorPlugin<SheetPointerPosition>>(CursorPlugin.symbol),
      coordinator: container.resolve<SheetRenderCoordinatorManager>(SheetRenderCoordinatorManager.symbol),
      types: container.resolve<CellTypeCatalog>(CellTypeCatalog.symbol),
      beforeToggle: () => {
        if (queries.has(IsCellEditingQuery) && queries.run(IsCellEditingQuery, undefined)) {
          commands.run(CommitCellEditCommand, undefined);
          return !queries.run(IsCellEditingQuery, undefined);
        }
        return true;
      },
    }),
  );
}
