import { createMoveRowOTOperation, createMoveColOTOperation } from '@searsuite/sear-domain-ot';
import { type AxisReorderPlan } from '@searsuite/sear-assembly-commands';
import { transformMergedRangesByMoves } from '@searsuite/sear-plugin-cell-merge';
import { DocTransaction, createDocSelectionOTStep } from '@searsuite/sear-domain-commands';
import {
  DocTableAttribute,
  type DocTableGridCell,
  DocTableCellAttribute,
  DocTableNodeType,
  type DocNodeRegistry,
  type DocTableGrid,
  type RichDocNode,
  type TableAttrs,
} from '@searsuite/sear-domain-doc';
import { projectAxisIndex, projectAxisInterval, Rect, type AxisChange } from '@searsuite/sear-foundation-rect';
import { createEmptyDocTableCell, editDocTableAxis, reorderDocTableAxis, projectDocTableCellFormats } from './DocTableStructure';

interface Anchor {
  readonly sourceRow: number;
  readonly sourceChild: number;
  readonly node: RichDocNode;
  readonly row: number;
  readonly endRow: number;
  readonly start: number;
  readonly end: number;
}

function spanAttrs(anchor: Anchor) {
  return [
    [DocTableCellAttribute.RowSpan, anchor.endRow - anchor.row],
    [DocTableCellAttribute.ColumnSpan, anchor.end - anchor.start],
  ] as const;
}

function materializeAnchor(anchor: Anchor, nodes: DocNodeRegistry): RichDocNode {
  const attrs = { ...anchor.node.attrs };
  for (const [attribute, size] of spanAttrs(anchor)) {
    if ((attrs[attribute] ?? 1) === size) continue;
    if (size === 1) delete attrs[attribute];
    else attrs[attribute] = size;
  }
  return nodes.create({ ...anchor.node, attrs });
}

/** Projects the original logical anchors and sparse dimensions into a changed grid.
 * Both tail resizing and contextual axis edits use this operation plan. Existing rows
 * and cells retain their identity; a merge crossing deleted rows moves its surviving anchor.
 */
export function editDocTableGrid(
  transaction: DocTransaction,
  table: RichDocNode,
  tablePath: readonly number[],
  grid: DocTableGrid,
  rowChange: AxisChange,
  columnChange: AxisChange,
  nodes: DocNodeRegistry,
  defaultColumnWidth?: number,
): void {
  const rows = grid.rows.length + rowChange.delta;
  const columns = grid.columns + columnChange.delta;
  const edits = projectTableGrid(table, tablePath, grid, rows, columns, nodes,
    (row) => projectAxisIndex(row, rowChange),
    (cell) => {
      const [row, endRow] = projectAxisInterval(cell.row, cell.endRow, rowChange);
      const [start, end] = projectAxisInterval(cell.start, cell.end, columnChange);
      return { row, endRow, start, end };
    });
  const attrs = table.attrs as TableAttrs;
  for (const [attribute, count] of [[DocTableAttribute.Rows, rows], [DocTableAttribute.Columns, columns]] as const)
    if (attrs[attribute] !== count) edits.updateAttrs([...tablePath], attribute, count, attrs[attribute]);
  for (const [attribute, count, change] of [
    [DocTableAttribute.RowHeights, grid.rows.length, rowChange], [DocTableAttribute.ColumnWidths, grid.columns, columnChange],
  ] as const) {
    const previous = attrs[attribute];
    if (previous && change.delta) edits.updateAttrs([...tablePath], attribute,
      editDocTableAxis(previous, count, change), previous);
  }
  for (const { attribute, next, previous } of projectDocTableCellFormats(attrs,
    [grid.rows.length, grid.columns], [rows, columns],
    (row) => projectAxisIndex(row, rowChange), (column) => projectAxisIndex(column, columnChange)))
    edits.updateAttrs([...tablePath], attribute, next, previous);
  if (!attrs[DocTableAttribute.ColumnWidths] && columnChange.delta && defaultColumnWidth !== undefined)
    edits.updateAttrs([...tablePath], DocTableAttribute.ColumnWidths,
      { shape: [1, columns], defaultValue: defaultColumnWidth, data: [], indptr: [], indices: [0, 0] }, undefined);
  transaction.addStep(createDocSelectionOTStep(edits.steps.flatMap((step) => step.ops)));
}

/** Moves the existing table anchors and sparse dimensions using the Sheet axis permutation. */
export function moveDocTableGrid(
  transaction: DocTransaction,
  table: RichDocNode,
  tablePath: readonly number[],
  grid: DocTableGrid,
  axis: 0 | 1,
  plan: AxisReorderPlan,
  nodes: DocNodeRegistry,
): void {
  const operations = plan.swaps.map(([from, to]) => axis === 0
    ? createMoveRowOTOperation([from], [to])
    : createMoveColOTOperation([from], [to]));
  const edits = projectTableGrid(table, tablePath, grid, grid.rows.length, grid.columns, nodes,
    (row) => axis === 0 ? plan.projectIndex(row) : row,
    (cell) => {
      if (cell.endRow - cell.row > 1 || cell.end - cell.start > 1) {
        const range = new Rect([[cell.row, cell.start], [cell.endRow - 1, cell.end - 1]]);
        transformMergedRangesByMoves([range], operations);
        const [row, start] = range.getPoint(0);
        const [lastRow, lastColumn] = range.getPoint(1);
        return { row, endRow: lastRow + 1, start, end: lastColumn + 1 };
      }
      const row = axis === 0 ? plan.projectIndex(cell.row) : cell.row;
      const start = axis === 1 ? plan.projectIndex(cell.start) : cell.start;
      return { row, endRow: row + 1, start, end: start + 1 };
    });
  const shape: [number, number] = [grid.rows.length, grid.columns];
  for (const { attribute, next, previous } of projectDocTableCellFormats(table.attrs as TableAttrs, shape, shape,
    (row) => axis === 0 ? plan.projectIndex(row) : row, (column) => axis === 1 ? plan.projectIndex(column) : column))
    edits.updateAttrs([...tablePath], attribute, next, previous);
  const attribute = axis === 0 ? DocTableAttribute.RowHeights : DocTableAttribute.ColumnWidths;
  const previous = (table.attrs as TableAttrs)[attribute];
  if (previous) edits.updateAttrs([...tablePath], attribute,
    reorderDocTableAxis(previous, axis === 0 ? grid.rows.length : grid.columns, plan.swaps), previous);
  transaction.addStep(createDocSelectionOTStep(edits.steps.flatMap((step) => step.ops)));
}

/** Materializes both axis changes and permutations through the same granular Doc operations. */
function projectTableGrid(
  table: RichDocNode,
  tablePath: readonly number[],
  grid: DocTableGrid,
  rows: number,
  columns: number,
  nodes: DocNodeRegistry,
  projectRow: (row: number) => number | undefined,
  projectCell: (cell: DocTableGridCell) => Pick<Anchor, 'row' | 'endRow' | 'start' | 'end'>,
): DocTransaction {
  const anchors: Anchor[][] = Array.from({ length: rows }, () => []);
  const sourceRows: (number | undefined)[] = Array(rows).fill(undefined);
  for (const [row, placement] of grid.rows.entries()) {
    const projected = projectRow(row);
    if (projected !== undefined) sourceRows[projected] = row;
    for (const cell of placement.cells) {
      const bounds = projectCell(cell);
      if (bounds.row === bounds.endRow || bounds.start === bounds.end) continue;
      anchors[bounds.row].push({ sourceRow: row, sourceChild: cell.childIndex,
        node: table.content[row].content[cell.childIndex], ...bounds });
    }
  }

  const edits = new DocTransaction();
  const currentRows: (number | undefined)[] = [];
  for (let row = 0; row < grid.rows.length; row++)
    if (projectRow(row) !== undefined) currentRows.push(row);
  for (let row = grid.rows.length - 1; row >= 0; row--)
    if (projectRow(row) === undefined) edits.deleteNode([...tablePath, row], table.content[row]);

  let carried: Anchor[] = [];
  for (let row = 0; row < rows; row++) {
    carried = carried.filter((anchor) => anchor.endRow > row);
    const current = anchors[row];
    const occupied = [...carried, ...current].sort((left, right) => left.start - right.start);
    // Materialize uncovered slots in logical order, including ragged gaps before a carried merge.
    const desired: (Anchor | undefined)[] = [];
    let column = 0;
    for (const anchor of occupied) {
      for (; column < anchor.start; column++) desired.push(undefined);
      if (anchor.row === row) desired.push(anchor);
      column = anchor.end;
    }
    for (; column < columns; column++) desired.push(undefined);
    carried = occupied;

    const sourceRow = sourceRows[row];
    const path = [...tablePath, row];
    if (sourceRow === undefined) {
      edits.insertNode(path, nodes.create({ type: DocTableNodeType.Row,
        content: desired.map((anchor) => anchor ? materializeAnchor(anchor, nodes) : createEmptyDocTableCell(nodes)) }));
      currentRows.splice(row, 0, undefined);
      continue;
    }
    moveRetainedNode(edits, tablePath, currentRows, sourceRow, row);
    const retained = new Set(current.filter((anchor) => anchor.sourceRow === sourceRow).map((anchor) => anchor.sourceChild));
    const source = table.content[sourceRow];
    const currentChildren: (number | undefined)[] = source.content.flatMap((_, child) => retained.has(child) ? [child] : []);
    for (let child = source.content.length - 1; child >= 0; child--)
      if (!retained.has(child)) edits.deleteNode([...path, child], source.content[child]);
    desired.forEach((anchor, child) => {
      const cellPath = [...path, child];
      if (!anchor || anchor.sourceRow !== sourceRow) {
        edits.insertNode(cellPath, anchor ? materializeAnchor(anchor, nodes) : createEmptyDocTableCell(nodes));
        currentChildren.splice(child, 0, undefined);
        return;
      }
      moveRetainedNode(edits, path, currentChildren, anchor.sourceChild, child);
      for (const [attribute, size] of spanAttrs(anchor)) {
        const previous = anchor.node.attrs[attribute];
        if ((previous ?? 1) !== size) edits.updateAttrs(cellPath, attribute, size > 1 ? size : undefined, previous);
      }
    });
  }

  return edits;
}

/** Reconciles retained siblings with the projected order using Doc's existing node-move OT. */
function moveRetainedNode(edits: DocTransaction, path: readonly number[], current: (number | undefined)[],
  source: number, destination: number): void {
  if (current[destination] === source) return;
  const from = current.indexOf(source, destination + 1);
  edits.moveNode([...path, from], destination);
  current.splice(from, 1);
  current.splice(destination, 0, source);
}
