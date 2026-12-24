import {
  createSheetTransaction,
  planSheetRangeCellUpdates,
  defineSheetCommand,
  SheetCommandBus,
  TransactionPipelineCommand,
  type SheetRangeInput,
} from '@searsuite/sear-assembly-commands';
import { type PluginKey } from '@searsuite/sear-assembly-plugin';
import { type CellBorderMatrix } from './CellBorderMatrix';
import { type SheetBorderPreset, type SheetBorderStroke } from './SheetCellBorder';
import { assertBorderPreset, assertBorderStroke } from './CellBorderValidation';
import { normalizeBorderRange } from './CellBorderRange';
import { planCellBorders } from './CellBorderPlanning';

/** Range-border command; all neighbor changes belong to the same transaction. */
export const SetRangeCellBorderCommand = defineSheetCommand<SheetSetRangeCellBorderInput>('range.setCellBorder');
/** Public range-border input. */
interface BorderRangeEdit extends SheetRangeInput {
  readonly preset: SheetBorderPreset;
  readonly stroke: SheetBorderStroke;
}

/** Applies the given border edits in order, including edges shared by adjacent ranges. */
export interface SheetSetRangeCellBorderInput {
  readonly borders: readonly BorderRangeEdit[];
}

/** Registers commands through the border owner's current matrix. */
export function registerCellBorderCommands(
  commands: SheetCommandBus,
  target: PluginKey,
  read: () => CellBorderMatrix,
): void {
  commands.register(SetRangeCellBorderCommand, (input) => {
    const matrix = read();
    const operations = createSetRangeCellBorderOperations(input, matrix);
    return new TransactionPipelineCommand(SetRangeCellBorderCommand.id, createSheetTransaction(target, operations));
  });
}

/** Plans the same border transaction for Sheet and other table owners. */
export function createSetRangeCellBorderOperations(input: SheetSetRangeCellBorderInput, matrix: CellBorderMatrix) {
  return planSheetRangeCellUpdates(
    input.borders,
    (row, column) => matrix.getItem(row, column),
    (entry, getItem) => {
      assertBorderPreset(entry.preset);
      assertBorderStroke(entry.stroke);
      const range = normalizeBorderRange(entry, matrix.shape);
      return planCellBorders({ shape: matrix.shape, getItem }, range, entry.preset, entry.stroke);
    },
  );
}
