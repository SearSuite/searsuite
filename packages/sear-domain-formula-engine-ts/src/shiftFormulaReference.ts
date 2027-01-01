import {
  FormulaErrorCode,
  FormulaNodeKind,
  shiftStructureInterval,
  shiftStructureCoordinate,
  StructureChangeAxis,
  type FormulaAST,
  type FormulaReferenceNode,
  type FormulaReferenceShiftOptions,
  type StructureChange,
} from '@searsuite/sear-domain-formula-engine';

/** Locks constrain relative offsets. Sheet edits can explicitly follow the target record instead. */
export function shiftFormulaReference(
  node: FormulaReferenceNode,
  changes: readonly StructureChange[],
  options: FormulaReferenceShiftOptions,
): FormulaAST {
  if ('sheetName' in node && !options.isLocalSheet?.(node.sheetName)) return node;
  const band = options.band;
  if (band) {
    const index = band.axis === 'row' ? 0 : 1;
    if (node.kind === FormulaNodeKind.Cell || node.kind === FormulaNodeKind.WorkbookCell) {
      const point = index === 0 ? node.row : node.col;
      if (point < band.start || point > band.end) return node;
    } else if (node.kind === FormulaNodeKind.Range || node.kind === FormulaNodeKind.WorkbookRange) {
      if (Math.min(node.start[index], node.end[index]) < band.start ||
          Math.max(node.start[index], node.end[index]) > band.end) return node;
    } else return node;
  }
  const fixed = (locked: boolean) => locked && !options.trackTargets;
  const invalid = { kind: FormulaNodeKind.Error, code: FormulaErrorCode.Reference } as const;
  switch (node.kind) {
    case FormulaNodeKind.Cell:
    case FormulaNodeKind.WorkbookCell: {
      const row = shiftStructureCoordinate({
        coordinate: node.row, axis: StructureChangeAxis.Row, changes, absolute: fixed(node.absRow),
      });
      const col = shiftStructureCoordinate({
        coordinate: node.col, axis: StructureChangeAxis.Col, changes, absolute: fixed(node.absCol),
      });
      if (row.deleted || col.deleted)
        return { kind: FormulaNodeKind.Cell, row: -1, col: -1, absRow: false, absCol: false };
      return row.value === node.row && col.value === node.col ? node : { ...node, row: row.value, col: col.value };
    }
    case FormulaNodeKind.RowRange: {
      const rows = shiftStructureInterval(node.startRow, node.endRow, fixed(node.absStartRow), fixed(node.absEndRow),
        StructureChangeAxis.Row, changes);
      if (!rows) return invalid;
      return rows[0] === node.startRow && rows[1] === node.endRow ? node : { ...node, startRow: rows[0], endRow: rows[1] };
    }
    case FormulaNodeKind.ColumnRange: {
      const cols = shiftStructureInterval(node.startCol, node.endCol, fixed(node.absStartCol), fixed(node.absEndCol),
        StructureChangeAxis.Col, changes);
      if (!cols) return invalid;
      return cols[0] === node.startCol && cols[1] === node.endCol ? node : { ...node, startCol: cols[0], endCol: cols[1] };
    }
    case FormulaNodeKind.Range:
    case FormulaNodeKind.WorkbookRange: {
      const rows = node.kind === FormulaNodeKind.WorkbookRange && node.wholeColumns
        ? [node.start[0], node.end[0]]
        : shiftStructureInterval(node.start[0], node.end[0], fixed(node.absStartRow), fixed(node.absEndRow),
            StructureChangeAxis.Row, changes);
      const cols = shiftStructureInterval(node.start[1], node.end[1], fixed(node.absStartCol), fixed(node.absEndCol),
        StructureChangeAxis.Col, changes);
      if (!rows || !cols)
        return {
          kind: FormulaNodeKind.Range, start: [-1, -1], end: [-1, -1],
          absStartRow: false, absStartCol: false, absEndRow: false, absEndCol: false,
        };
      if (rows[0] === node.start[0] && rows[1] === node.end[0] && cols[0] === node.start[1] && cols[1] === node.end[1])
        return node;
      return { ...node, start: [rows[0], cols[0]], end: [rows[1], cols[1]] };
    }
  }
}
