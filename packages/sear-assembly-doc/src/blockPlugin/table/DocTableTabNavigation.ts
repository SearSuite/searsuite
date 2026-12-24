import { moveSelection, SelectionMoveDirection, type MoveSelectionCommandInput } from '@searsuite/sear-assembly-commands';
import {
  createDocTextSelectionState,
  DocSelectionPointType,
  DocTableSelectionMode,
  findDocTableGridCell,
  findSelectionTextPoint,
  getPrimaryDocSelection,
  isDocTableSelection,
  isDocTextSelection,
  type DocCellSelectionPoint,
  type DocSelectionContext,
  type DocSelectionRegistry,
  type DocSelectionState,
  type DocTableGrid,
  type DocTableGridCell,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { resolveDocTableActionTarget } from './DocTableActions';

/** Resolves a logical slot to a source cell and skips gaps in ragged rows. */
function findRowTarget(grid: DocTableGrid, row: number, column: number, backward: boolean): DocTableGridCell | undefined {
  const exact = findDocTableGridCell(grid, row, column);
  if (exact) return exact;
  const sourceRows = grid.hasSpans ? grid.rows.slice(0, row + 1) : [grid.rows[row]];
  let closest: DocTableGridCell | undefined;
  for (const { cells } of sourceRows) {
    for (const cell of cells) {
      if (row >= cell.endRow) continue;
      if (backward ? cell.end <= column && (!closest || cell.end > closest.end)
        : cell.start >= column && (!closest || cell.start < closest.start)) closest = cell;
    }
  }
  return closest;
}

/** Plans a caret or active-cell move within the current native table. */
export function planDocTableTab(
  document: RichDocNode[], nodes: DocSelectionContext['nodes'], registry: DocSelectionRegistry,
  state: DocSelectionState, backward: boolean,
): { readonly selection: DocSelectionState; readonly cell: DocCellSelectionPoint } | undefined {
  const primary = getPrimaryDocSelection(state);
  if (!primary || state.selections.length !== 1) return undefined;
  const text = isDocTextSelection(primary) && !primary.draft ? primary : undefined;
  if (!text && (!isDocTableSelection(primary) || primary.mode !== DocTableSelectionMode.Cells)) return undefined;

  const caret = text && createDocTextSelectionState({ anchor: text.head, head: text.head });
  const target = resolveDocTableActionTarget(document, caret ?? state);
  if (!target) return undefined;
  const { grid, table, selection, cells } = target;
  const { tablePath } = selection;
  const sourcePoint = selection.activeCell ?? selection.head;
  const source = findDocTableGridCell(grid, sourcePoint.row, sourcePoint.column);
  if (!source) return undefined;
  const sourcePath = [...tablePath, source.row, source.childIndex];
  if (text && !sourcePath.every((part, depth) => text.anchor.path[depth] === part)) return undefined;

  let next: DocTableGridCell;
  if (!text && cells.length > 1) {
    // A Doc range contains source cells in row order, so merged slots count only once.
    const index = cells.indexOf(source);
    const step = backward ? -1 : 1;
    next = index < 0 ? cells[backward ? cells.length - 1 : 0] : cells[(index + step + cells.length) % cells.length];
  } else {
    const findMerge: MoveSelectionCommandInput['findMerge'] = ([row, column]) => {
      const cell = findDocTableGridCell(grid, row, column);
      if (!cell || (cell.endRow === cell.row + 1 && cell.end === cell.start + 1)) return undefined;
      return { start: [cell.row, cell.start], end: [cell.endRow - 1, cell.end - 1] };
    };
    const { anchor: [row, column] } = moveSelection({
      focus: [source.row, source.start], direction: backward ? SelectionMoveDirection.Left : SelectionMoveDirection.Right,
      lastRow: grid.rows.length - 1, lastCol: grid.columns - 1, findMerge,
    });
    next = findRowTarget(grid, row, column, backward) ?? source;
  }

  const cell: DocCellSelectionPoint = {
    type: DocSelectionPointType.Cell, tablePath, row: next.row, column: next.start,
  };
  if (next === source && (text || cells.length === 1)) return { selection: state, cell };
  if (text) {
    const path = [...tablePath, next.row, next.childIndex];
    const point = findSelectionTextPoint(table.content[next.row].content[next.childIndex], path, 'start', { document, nodes });
    if (point) {
      const cursor = { path: point.path, offset: point.offset };
      return { selection: createDocTextSelectionState({ anchor: cursor, head: cursor }), cell };
    }
  }
  const position = { row: cell.row, column: cell.column };
  const nextSelection = !text && cells.length > 1
    ? { ...selection, activeCell: position }
    : { ...selection, anchor: position, head: position, activeCell: undefined };
  return { selection: registry.withPrimary([nextSelection]), cell };
}
