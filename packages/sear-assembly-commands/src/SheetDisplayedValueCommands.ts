import { defineSheetQuery } from './SheetQueryDefinition';
import { defineSheetCommand } from './SheetCommandDefinition';
import { LocalActionCommand } from './transactionCommands/LocalActionCommand';
import { type SheetCommandBus } from './SheetCommandBus';
import { SheetDisplayedValueChanges, type SheetDisplayedValueCoordinate } from '@searsuite/sear-domain-cell-types';

export interface SheetDisplayedCell {
  readonly text: string;
  readonly hyperlink?: string;
}

/** Formatted cell text and optional link destination for host controls. */
export const ReadSheetDisplayedCellQuery = defineSheetQuery<SheetDisplayedValueCoordinate, SheetDisplayedCell>(
  'sheet.displayedValues.cell',
);

/** Publishes derived display changes through the owning Sheet command bus. */
export const PublishSheetDisplayedValueChangesCommand = defineSheetCommand<readonly SheetDisplayedValueCoordinate[]>(
  'sheet.displayedValues.publish',
);

export function registerSheetDisplayedValueCommands(
  commands: SheetCommandBus,
  changes: SheetDisplayedValueChanges,
): void {
  commands.register(
    PublishSheetDisplayedValueChangesCommand,
    (cells) => new LocalActionCommand(PublishSheetDisplayedValueChangesCommand.id, () => changes.publish(cells)),
  );
}
