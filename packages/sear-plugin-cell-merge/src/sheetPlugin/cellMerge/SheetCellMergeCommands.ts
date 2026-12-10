import {
  defineSheetCommand,
  defineSheetQuery,
  SheetCommandBus,
  SheetQueryRegistry,
  type SheetRangeInput,
} from '@searsuite/sear-assembly-commands';
import { createMergeCommand, createUnmergeCommand } from './SheetCellMergeCommandFactory';
import {
  type SheetCellMergeActionDataSource,
  type SheetMergeAnalysis,
  type SheetMergeInput,
  type SheetMergeRangeInput,
} from './SheetCellMergeCommandContracts';
import { analyzeMergeCells, normalizeSheetMergeRange, sameSheetMergeRange } from './SheetCellMergeOperations';

export const AnalyzeMergeCellsQuery = defineSheetQuery<SheetRangeInput, SheetMergeAnalysis | null>(
  'range.analyzeMergeCells',
);
/** Merge the disjoint rectangles in ranges together as one undoable edit. */
export const MergeCellsCommand = defineSheetCommand<SheetMergeInput>('range.mergeCells');
export const UnmergeCellsCommand = defineSheetCommand<SheetRangeInput>('range.unmergeCells');
export const ToggleMergeCellsCommand = defineSheetCommand<SheetMergeRangeInput>('range.toggleMergeCells');

/** Registers every command owned by SheetCellMergePlugin. */
export function registerSheetCellMergeCommands(
  commands: SheetCommandBus,
  dataSource: SheetCellMergeActionDataSource,
): void {
  commands.register(MergeCellsCommand, (input) => createMergeCommand(MergeCellsCommand.id, input.ranges, dataSource));
  commands.register(UnmergeCellsCommand, (range) => createUnmergeCommand(UnmergeCellsCommand.id, range, dataSource));
  commands.register(ToggleMergeCellsCommand, (range) => {
    const matrix = dataSource.readMatrix();
    const target = normalizeSheetMergeRange(range, matrix.shape);
    const existing = matrix.findRange(...target.start);
    return existing && sameSheetMergeRange(target, existing)
      ? createUnmergeCommand(ToggleMergeCellsCommand.id, range, dataSource)
      : createMergeCommand(ToggleMergeCellsCommand.id, [range], dataSource);
  });
}

export function registerSheetCellMergeQueries(
  queries: SheetQueryRegistry,
  dataSource: SheetCellMergeActionDataSource,
): void {
  queries.register(AnalyzeMergeCellsQuery, (input) => analyzeMergeCells(input, dataSource));
}

export {
  type SheetCellMergeActionDataSource,
  type SheetCellMergeCommandDataSource,
  type SheetCellMergeContentSource,
  type SheetMergeAnalysis,
  type SheetMergeDiscardedCell,
  type SheetMergeInput,
  type SheetMergeRangeInput,
} from './SheetCellMergeCommandContracts';
export {
  analyzeMergeCells,
  createMergeCellsOperations,
  createUnmergeCellsOperations,
} from './SheetCellMergeOperations';
