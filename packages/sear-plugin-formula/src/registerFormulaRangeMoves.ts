import { type IFormulaParser, moveFormulaReferences, parseStoredFormula } from '@searsuite/sear-domain-formula-engine';
import { FormulaFormatter } from '@searsuite/sear-domain-formula-engine-ts';
import { SheetRangeMoveRegistry, isPointInSheetMoveRange } from '@searsuite/sear-assembly-plugin';
import { CellType, type CellMatrixElement } from '@searsuite/sear-domain-cell-types';
import { MatrixOTActionName, createUpdateCellOTOperation, isUpdateCellOperation, MatrixCellUpdateIntent } from '@searsuite/sear-domain-ot';
import { SheetDataPlugin } from '@searsuite/sear-plugin-sheet-data';
import { readSheetDataMatrix } from '@searsuite/sear-domain-sheet';
import type { FormulaResultStore } from './FormulaResultStore';
import { SearError } from '@searsuite/sear-foundation-error';
import { type DataEngine } from '@searsuite/sear-domain-state';

/** Rewrites the value owner's plan and surviving formulas against one original reference space. */
export function registerFormulaRangeMoves(
  registry: SheetRangeMoveRegistry,
  parser: IFormulaParser,
  data: DataEngine,
  results: FormulaResultStore,
): void {
  const formatter = new FormulaFormatter();
  registry.register({
    id: 'sheet.formula.references.rangeMove',
    validate: ({ source, destination }) => {
      for (const range of [source, destination]) {
        results.forEachSpillInRange(...range.start, ...range.end, (row, column) => {
          const anchor = results.getSpillAnchor(row, column);
          if (!anchor || isPointInSheetMoveRange(range, ...anchor)) return;
          if (range === destination && isPointInSheetMoveRange(source, ...anchor)) return;
          throw new SearError('Cannot move part of a spilled array. Include its anchor formula.');
        });
      }
    },
    plan: () => [],
    transformPlans: ({ source, destination, deleteShift }, plans) => {
      const move = {
        start: source.start,
        end: source.end,
        rowOffset: destination.start[0] - source.start[0],
        columnOffset: destination.start[1] - source.start[1],
      };
      const rewrite = (cell: CellMatrixElement | null): CellMatrixElement | null => {
        if (!cell || cell.type !== CellType.Formula || !cell.formula) return cell;
        const ast = parseStoredFormula(parser, cell.formula);
        const axis = deleteShift === 'up' ? 0 : 1;
        const cross = axis === 0 ? 1 : 0;
        const next = deleteShift ? parser.shiftReferences(ast, [{
          type: axis === 0 ? MatrixOTActionName.RowDelete : MatrixOTActionName.ColDelete,
          index: destination.start[axis],
          count: source.start[axis] - destination.start[axis],
        }], {
          trackTargets: true,
          band: { axis: cross === 0 ? 'row' : 'column', start: source.start[cross], end: source.end[cross] },
        }) : moveFormulaReferences(ast, move);
        return next === ast ? cell : { ...cell, formula: formatter.format(next) };
      };
      return plans.map((plan) => {
        if (plan.target !== SheetDataPlugin.pluginKey) return plan;
        const operations = plan.operations.map((operation) => {
          if (!isUpdateCellOperation<CellMatrixElement | null>(operation)) return operation;
          const cell = operation.uc.value ?? null;
          const next = rewrite(cell);
          return next === cell
            ? operation
            : createUpdateCellOTOperation(operation.p, next, operation.uc.prev, operation.uc.intent);
        });
        readSheetDataMatrix(data)?.forEachStored((cell, row, column) => {
          if (isPointInSheetMoveRange(source, row, column) || isPointInSheetMoveRange(destination, row, column)) return;
          const next = rewrite(cell);
          if (next !== cell)
            operations.push(createUpdateCellOTOperation([row, column], next, cell, MatrixCellUpdateIntent.Relocation));
        });
        return { ...plan, operations };
      });
    },
  });
}
