import {
  createSheetTransaction,
  type SheetRangeInput,
  PipelineExecutionCommand,
  TransactionPipelineCommand,
} from '@searsuite/sear-assembly-commands';
import { Pipeline } from '@searsuite/sear-assembly-plugin';
import { createUpdateCellOTOperation, type UpdateCellOTOperation } from '@searsuite/sear-domain-ot';
import { type SheetCellMerge } from '../../CellMergeMatrix';
import { SearError } from '@searsuite/sear-foundation-error';
import { Rect } from '@searsuite/sear-foundation-rect';
import { deepEqual } from '@searsuite/sear-foundation-utils';
import {
  type SheetCellMergeActionDataSource,
  type SheetMergeAnalysis,
  type SheetMergeDiscardedCell,
  type SheetMergeRangeInput,
} from './SheetCellMergeCommandContracts';
import { SheetCellMergeConfirmationError } from './SheetCellMergeConfirmationError';
import {
  readMergeContents,
  rangesOverlap,
  createMergeCellsOperations,
  createUnmergeCellsOperations,
  normalizeSheetMergeRange,
  sameSheetMergePoint,
} from './SheetCellMergeOperations';

export function createUnmergeCommand(id: string, range: SheetRangeInput, dataSource: SheetCellMergeActionDataSource) {
  return new TransactionPipelineCommand(
    id,
    createSheetTransaction(dataSource.target, createUnmergeCellsOperations(range, dataSource)),
  );
}

export function createMergeCommand(
  id: string,
  ranges: readonly SheetMergeRangeInput[],
  dataSource: SheetCellMergeActionDataSource,
): TransactionPipelineCommand | PipelineExecutionCommand {
  if (!Array.isArray(ranges) || !ranges.length) throw new SearError('Provide at least one merge range.');
  const mergeOperations: UpdateCellOTOperation<SheetCellMerge>[] = [];
  const contentOperations: UpdateCellOTOperation<unknown>[] = [];
  const planned: Rect[] = [];
  const shape = dataSource.readMatrix().shape;

  // Plan the entire batch before submitting either owner's transaction.
  for (const range of ranges) {
    const target = normalizeSheetMergeRange(range, shape);
    if (planned.some((other) => rangesOverlap(target, other))) {
      throw new SearError('Sheet cell merge ranges in the same batch cannot overlap.', { range: target });
    }
    planned.push(new Rect([target.start, target.end]));
    const operations = createMergeCellsOperations(range, dataSource);
    if (!operations.length) continue;
    mergeOperations.push(...operations);
    const analysis = readMergeContents(target.start, target.end, dataSource);
    appendContentOperations(analysis, range.confirmation, contentOperations);
  }

  const merges = createSheetTransaction(dataSource.target, mergeOperations);
  if (!contentOperations.length) return new TransactionPipelineCommand(id, merges);
  const pipeline = new Pipeline(id);
  pipeline.addTransaction(
    'clear-merged-cell-contents',
    createSheetTransaction(dataSource.cellContent.target, contentOperations),
  );
  pipeline.addTransaction('merge-cells', merges);
  return new PipelineExecutionCommand(id, pipeline);
}

function appendContentOperations(
  analysis: SheetMergeAnalysis,
  confirmation: SheetMergeAnalysis | undefined,
  contentOperations: UpdateCellOTOperation<unknown>[],
): void {
  const discarded = analysis.discardedCells;
  if (discarded.length > 0 && !confirmation) throw new SheetCellMergeConfirmationError('required');
  if (confirmation && !sameAnalysis(analysis, confirmation)) {
    throw new SheetCellMergeConfirmationError('changed');
  }
  const retained = analysis.retainedCell;
  const moveRetained = retained !== null && !sameSheetMergePoint([retained.row, retained.column], analysis.start);
  const cellsToClear = moveRetained && retained ? [retained, ...discarded] : discarded;
  for (const { row, column, value } of cellsToClear) {
    contentOperations.push(createUpdateCellOTOperation([row, column], null, value));
  }
  if (moveRetained && retained) {
    contentOperations.push(createUpdateCellOTOperation(analysis.start, retained.value, null));
  }
}

function sameAnalysis(current: SheetMergeAnalysis, expected: SheetMergeAnalysis): boolean {
  return (
    sameSheetMergePoint(current.start, expected.start) &&
    sameSheetMergePoint(current.end, expected.end) &&
    sameOccupiedCell(current.retainedCell, expected.retainedCell) &&
    current.discardedCells.length === expected.discardedCells.length &&
    current.discardedCells.every((cell, index) => {
      const previous = expected.discardedCells[index];
      return previous !== undefined && sameOccupiedCell(cell, previous);
    })
  );
}

function sameOccupiedCell(current: SheetMergeDiscardedCell | null, expected: SheetMergeDiscardedCell | null): boolean {
  if (current === null || expected === null) return current === expected;
  return current.row === expected.row && current.column === expected.column && deepEqual(current.value, expected.value);
}
