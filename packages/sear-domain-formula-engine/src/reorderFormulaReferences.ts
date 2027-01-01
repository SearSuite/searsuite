import { type FormulaAST } from './FormulaAST';
import { FormulaNodeKind } from './FormulaNodeKind';
import { type StructureMoveChange } from './StructureMoveChange';
import { StructureChangeAxis } from './StructureChangeAxis';
import { shiftStructureInterval } from './shiftStructureInterval';
import { shiftStructureCoordinate } from './shiftStructureCoordinate';
import { mapFormulaReferenceNodes } from './mapFormulaReferenceNodes';
import { type FormulaStructureMoveOptions } from './FormulaStructureMoveOptions';

/** Reorders reference identities (including absolute references) through the entire permutation. */
export function reorderFormulaReferences(
  ast: FormulaAST,
  changes: readonly StructureMoveChange[],
  options: FormulaStructureMoveOptions = {},
): FormulaAST {
  const shift = (coordinate: number, axis: StructureChangeAxis) =>
    shiftStructureCoordinate({ coordinate, axis, changes }).value;
  // Move changes cannot delete an interval.
  const interval = (start: number, end: number, axis: StructureChangeAxis) =>
    shiftStructureInterval(start, end, false, false, axis, changes)!;
  const point = ([row, column]: readonly [number, number]): [number, number] => [
    shift(row, StructureChangeAxis.Row),
    shift(column, StructureChangeAxis.Col),
  ];
  return mapFormulaReferenceNodes(ast, (node) => {
    if (
      (node.kind === FormulaNodeKind.WorkbookCell || node.kind === FormulaNodeKind.WorkbookRange) &&
      node.sheetName.toLowerCase() !== options.sheetName?.toLowerCase()
    )
      return node;
    if (
      options.includeUnqualified === false &&
      node.kind !== FormulaNodeKind.WorkbookCell &&
      node.kind !== FormulaNodeKind.WorkbookRange
    )
      return node;
    switch (node.kind) {
      case FormulaNodeKind.Cell:
      case FormulaNodeKind.WorkbookCell: {
        const [row, col] = point([node.row, node.col]);
        return row === node.row && col === node.col ? node : { ...node, row, col };
      }
      case FormulaNodeKind.Range:
      case FormulaNodeKind.WorkbookRange: {
        const rows = node.kind === FormulaNodeKind.WorkbookRange && node.wholeColumns
          ? [node.start[0], node.end[0]] : interval(node.start[0], node.end[0], StructureChangeAxis.Row);
        const cols = interval(node.start[1], node.end[1], StructureChangeAxis.Col);
        if (rows[0] === node.start[0] && cols[0] === node.start[1] &&
            rows[1] === node.end[0] && cols[1] === node.end[1]) return node;
        return { ...node, start: [rows[0], cols[0]], end: [rows[1], cols[1]] };
      }
      case FormulaNodeKind.RowRange: {
        const [startRow, endRow] = interval(node.startRow, node.endRow, StructureChangeAxis.Row);
        return startRow === node.startRow && endRow === node.endRow ? node : { ...node, startRow, endRow };
      }
      case FormulaNodeKind.ColumnRange: {
        const [startCol, endCol] = interval(node.startCol, node.endCol, StructureChangeAxis.Col);
        return startCol === node.startCol && endCol === node.endCol ? node : { ...node, startCol, endCol };
      }
    }
  });
}
