import { sliceDocTableAxis, projectDocTableCellFormats } from './DocTableStructure';
import { planDocTableSelectionPaste } from './planDocTableSelectionPaste';
import {
  cloneRichDocument,
  DocTableAttribute,
  type TableAttrs,
  DocSelectionPointType,
  DocSelectionTargetType,
  DocSelectionType,
  DocTableNodeType,
  DocTableSelectionMode,
  findDocTableGridCell,
  findSelectionTextPoint,
  docPathsEqual,
  isDocTableSelection,
  resolveDocTableGrid,
  resolveNode,
  type BaseDocSelection,
  type DocCellPosition,
  type DocCellSelectionPoint,
  type DocSelectionContainer,
  type DocSelectionDefinition,
  type DocTableSelection,
  type DocTableGrid,
  type DocSelectionPoint,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { Rect, expandGridSelection } from '@searsuite/sear-foundation-rect';

/** Resolves the canonical selected rectangle including merged source anchors. */
export function resolveDocTableSelectionRange(
  selection: DocTableSelection, table: RichDocNode, grid: DocTableGrid = resolveDocTableGrid(table),
): Rect | undefined {
  if (grid.rows.length === 0 || grid.columns === 0) return undefined;
  const lastRow = grid.rows.length - 1,
    lastColumn = grid.columns - 1;
  const { anchor, head, mode } = selection;
  const row = (value: number) => Math.max(0, Math.min(lastRow, value));
  const column = (value: number) => Math.max(0, Math.min(lastColumn, value));
  const range = new Rect([
    [
      mode === DocTableSelectionMode.Columns || mode === DocTableSelectionMode.All
        ? 0
        : row(Math.min(anchor.row, head.row)),
      mode === DocTableSelectionMode.Rows || mode === DocTableSelectionMode.All
        ? 0
        : column(Math.min(anchor.column, head.column)),
    ],
    [
      mode === DocTableSelectionMode.Columns || mode === DocTableSelectionMode.All
        ? lastRow
        : row(Math.max(anchor.row, head.row)),
      mode === DocTableSelectionMode.Rows || mode === DocTableSelectionMode.All
        ? lastColumn
        : column(Math.max(anchor.column, head.column)),
    ],
  ]);
  const merges = grid.hasSpans
    ? grid.rows.flatMap(({ cells }) =>
        cells.flatMap((cell) =>
          cell.endRow - cell.row > 1 || cell.end - cell.start > 1
            ? [
                new Rect([
                  [cell.row, cell.start],
                  [cell.endRow - 1, cell.end - 1],
                ]),
              ]
            : [],
        ),
      )
    : [];
  return expandGridSelection(range, merges);
}

/** Resolves logical coordinates for a text caret inside a table's source cell. */
function resolveCellPoint(
  table: RichDocNode,
  path: readonly number[],
  point: DocSelectionPoint,
): DocCellSelectionPoint | undefined {
  if (point.type === DocSelectionPointType.Cell) return docPathsEqual(path, point.tablePath) ? point : undefined;
  if (point.type !== DocSelectionPointType.Text || !path.every((part, depth) => point.path[depth] === part))
    return undefined;
  const row = point.path[path.length],
    child = point.path[path.length + 1];
  const cell = resolveDocTableGrid(table).rows[row]?.cells[child];
  return cell && { type: DocSelectionPointType.Cell, tablePath: path, row, column: cell.start };
}

function cellPoint(tablePath: readonly number[], point: DocCellPosition): DocCellSelectionPoint {
  return { type: DocSelectionPointType.Cell, tablePath, ...point };
}

/** Table-owned selection semantics used by both renderers and Headless. */
export const docTableSelectionDefinition: DocSelectionDefinition = {
  type: DocSelectionType.Table,
  requiresDocumentMapping: () => true,
  normalize(selection, { document }) {
    if (!isDocTableSelection(selection)) return [];
    const table = resolveNode(document, [...selection.tablePath]);
    if (!table || table.type !== DocTableNodeType.Table) return [];
    const range = resolveDocTableSelectionRange(selection, table);
    if (!range) return [];
    const [start, end] = range.shape;
    const grid = resolveDocTableGrid(table);
    const bound = (point: DocCellPosition) => ({
      row: Math.max(0, Math.min(grid.rows.length - 1, Math.trunc(point.row))),
      column: Math.max(0, Math.min(grid.columns - 1, Math.trunc(point.column))),
    });
    if (
      ![selection.anchor.row, selection.anchor.column, selection.head.row, selection.head.column].every(
        Number.isSafeInteger,
      )
    )
      return [];
    const anchor = bound(selection.anchor),
      head = bound(selection.head);
    const { activeCell, ...selectionBounds } = selection;
    const active = selection.mode === DocTableSelectionMode.Cells && activeCell &&
      Number.isSafeInteger(activeCell.row) && Number.isSafeInteger(activeCell.column) &&
      activeCell.row >= start[0] && activeCell.row <= end[0] &&
      activeCell.column >= start[1] && activeCell.column <= end[1] ? activeCell : undefined;
    // Retain raw directed endpoints; rendering and commands resolve the merged extent.
    return [{ ...selectionBounds, anchor, head, ...(active ? { activeCell: { ...active } } : {}) }];
  },
  map(selection, changes) {
    if (!isDocTableSelection(selection)) return [];
    const { activeCell, ...selectionBounds } = selection;
    const anchor = changes.mapCell(cellPoint(selection.tablePath, selection.anchor));
    const head = changes.mapCell(cellPoint(selection.tablePath, selection.head));
    const active = activeCell && changes.mapCell(cellPoint(selection.tablePath, activeCell));
    return anchor && head
      ? [
          {
            ...selectionBounds,
            tablePath: anchor.tablePath,
            anchor: { row: anchor.row, column: anchor.column },
            head: { row: head.row, column: head.column },
            ...(active ? { activeCell: { row: active.row, column: active.column } } : {}),
          },
        ]
      : [];
  },
  resolveTargets(selection, { document }) {
    if (!isDocTableSelection(selection)) return [];
    const table = resolveNode(document, [...selection.tablePath]);
    if (!table) return [];
    const range = resolveDocTableSelectionRange(selection, table);
    if (!range) return [];
    const [start, end] = range.shape;
    const grid = resolveDocTableGrid(table);
    return grid.rows
      .slice(start[0], end[0] + 1)
      .flatMap(({ cells }) =>
        cells
          .filter((cell) => cell.start <= end[1] && cell.end > start[1])
          .map((cell) => ({
            type: DocSelectionTargetType.Cell,
            path: [...selection.tablePath, cell.row, cell.childIndex],
          })),
      );
  },
  contains(selection, point, { document }) {
    if (!isDocTableSelection(selection)) return false;
    const table = resolveNode(document, [...selection.tablePath]);
    const cell = table && resolveCellPoint(table, selection.tablePath, point);
    const rect = table && resolveDocTableSelectionRange(selection, table);
    if (!cell || !rect) return false;
    // A header represents its full axis, even though its logical point is the first cell.
    if (cell.mode === DocTableSelectionMode.Rows && selection.mode !== DocTableSelectionMode.Rows &&
        selection.mode !== DocTableSelectionMode.All) return false;
    if (cell.mode === DocTableSelectionMode.Columns && selection.mode !== DocTableSelectionMode.Columns &&
        selection.mode !== DocTableSelectionMode.All) return false;
    const [from, to] = rect.shape;
    return cell.row >= from[0] && cell.row <= to[0] && cell.column >= from[1] && cell.column <= to[1];
  },
  subtract(selection, covered, { document }) {
    if (
      !isDocTableSelection(selection) ||
      !isDocTableSelection(covered) ||
      !docPathsEqual(selection.tablePath, covered.tablePath)
    )
      return [selection];
    const table = resolveNode(document, [...selection.tablePath]);
    if (!table) return [];
    const a = resolveDocTableSelectionRange(selection, table),
      b = resolveDocTableSelectionRange(covered, table);
    if (!a || !b) return [selection];
    const [from, to] = a.shape,
      [start, end] = b.shape;
    const top = Math.max(from[0], start[0]),
      bottom = Math.min(to[0], end[0]);
    const left = Math.max(from[1], start[1]),
      right = Math.min(to[1], end[1]);
    if (top > bottom || left > right) return [selection];
    const fragments = [
      [from[0], from[1], top - 1, to[1]],
      [bottom + 1, from[1], to[0], to[1]],
      [top, from[1], bottom, left - 1],
      [top, right + 1, bottom, to[1]],
    ];
    return fragments
      .filter(([r1, c1, r2, c2]) => r1 <= r2 && c1 <= c2)
      .map(
        ([r1, c1, r2, c2]) =>
          ({
            ...selection,
            mode: DocTableSelectionMode.Cells,
            anchor: { row: r1, column: c1 },
            head: { row: r2, column: c2 },
          } as DocTableSelection),
      );
  },
  caret(selection, context) {
    if (!isDocTableSelection(selection)) return undefined;
    const table = resolveNode(context.document, [...selection.tablePath]);
    if (!table) return undefined;
    const grid = resolveDocTableGrid(table);
    const { row, column } = selection.activeCell ?? selection.head;
    const cell = findDocTableGridCell(grid, row, column);
    if (!cell) return undefined;
    const path = [...selection.tablePath, cell.row, cell.childIndex];
    return findSelectionTextPoint(table.content[cell.row].content[cell.childIndex], path, 'start', context);
  },
  selectAll(selection) {
    if (!isDocTableSelection(selection) || selection.mode === DocTableSelectionMode.All) return undefined;
    return { ...selection, mode: DocTableSelectionMode.All };
  },
  navigate(selection, delta, extend, { document }) {
    if (!isDocTableSelection(selection)) return undefined;
    const table = resolveNode(document, [...selection.tablePath]);
    if (!table) return undefined;
    const grid = resolveDocTableGrid(table);
    const { activeCell, ...selectionBounds } = selection;
    const current = extend ? selection.head : activeCell ?? selection.head;
    const source = findDocTableGridCell(grid, current.row, current.column);
    const row = source && delta.row ? (delta.row > 0 ? source.endRow : source.row - 1) : current.row + delta.row;
    const column =
      source && delta.column
        ? delta.column > 0
          ? source.end
          : source.start - 1
        : current.column + delta.column;
    const head = {
      row: Math.max(0, Math.min(grid.rows.length - 1, row)),
      column: Math.max(0, Math.min(grid.columns - 1, column)),
    };
    if (delta.lineEdge && delta.column) {
      head.column = delta.column < 0 ? 0 : grid.columns - 1;
    } else if (extend && delta.column && column < 0 && row > 0) {
      head.row = row - 1;
      head.column = grid.columns - 1;
    } else if (extend && delta.column && column >= grid.columns && row + 1 < grid.rows.length) {
      head.row = row + 1;
      head.column = 0;
    }
    return {
      ...selectionBounds,
      mode: DocTableSelectionMode.Cells,
      anchor: extend ? selection.anchor : head,
      head,
    } as DocTableSelection;
  },
  paste(selection, fragment, context, destination) {
    if (!isDocTableSelection(selection)) return undefined;
    if (destination && destination.count > 1 && fragment.blocks.length > 1 &&
        fragment.blocks.every(block => block.type === DocTableNodeType.Table)) {
      if (fragment.blocks.length !== destination.count) return undefined;
      return planDocTableSelectionPaste(selection, { blocks: [fragment.blocks[destination.index]] }, context);
    }
    return planDocTableSelectionPaste(selection, fragment, context);
  },
  capture(selection, { document }) {
    if (!isDocTableSelection(selection)) return null;
    const table = resolveNode(document, [...selection.tablePath]);
    if (!table) return null;
    const range = resolveDocTableSelectionRange(selection, table);
    if (!range) return null;
    const [start, end] = range.shape;
    const grid = resolveDocTableGrid(table);
    const rows = grid.rows.slice(start[0], end[0] + 1).map(({ cells }, index) => ({
      ...table.content[start[0] + index],
      content: cells
        .filter((cell) => cell.start >= start[1] && cell.start <= end[1])
        .map((cell) => table.content[cell.row].content[cell.childIndex]),
    }));
    const attrs: TableAttrs = {
      ...table.attrs,
      [DocTableAttribute.Rows]: end[0] - start[0] + 1,
      [DocTableAttribute.Columns]: end[1] - start[1] + 1,
    };
    const rowSizes = sliceDocTableAxis(attrs[DocTableAttribute.RowHeights], start[0], end[0]);
    const columnSizes = sliceDocTableAxis(attrs[DocTableAttribute.ColumnWidths], start[1], end[1]);
    if (rowSizes) attrs[DocTableAttribute.RowHeights] = rowSizes;
    if (columnSizes) attrs[DocTableAttribute.ColumnWidths] = columnSizes;
    for (const { attribute, next } of projectDocTableCellFormats(attrs,
      [grid.rows.length, grid.columns], [end[0] - start[0] + 1, end[1] - start[1] + 1],
      (row) => row >= start[0] && row <= end[0] ? row - start[0] : undefined,
      (column) => column >= start[1] && column <= end[1] ? column - start[1] : undefined)) {
      if (next) attrs[attribute] = next;
      else delete attrs[attribute];
    }
    const fragment = { ...table, attrs, content: rows } as RichDocNode;
    return { blocks: cloneRichDocument([fragment]), plainText: tablePlainText(fragment) };
  },
  bounds(selection) {
    const table = selection as DocTableSelection;
    return {
      anchor: { ...cellPoint(table.tablePath, table.anchor), mode: table.mode },
      head: { ...cellPoint(table.tablePath, table.head), mode: table.mode },
    };
  },
};

/** Partitions a cross-block gesture at the table boundary while preserving the directed cell range. */
export const docTableSelectionContainer: DocSelectionContainer = {
  nodeType: DocTableNodeType.Table,
  resolvePoint: resolveCellPoint,
  mapCell(table, point, changes) {
    const tablePath = changes.mapPath(point.tablePath);
    const next = tablePath && resolveNode(changes.afterDocument, [...tablePath]);
    if (!tablePath || !next || next.type !== DocTableNodeType.Table) return undefined;
    if (table === next) return { ...point, tablePath };
    const before = resolveDocTableGrid(table),
      after = resolveDocTableGrid(next);
    if (!after.rows.length || !after.columns) return undefined;
    const source = findDocTableGridCell(before, point.row, point.column);
    if (source) {
      const path = changes.mapPath([...point.tablePath, source.row, source.childIndex]);
      const cell = path && after.rows[path[tablePath.length]]?.cells[path[tablePath.length + 1]];
      if (cell)
        return {
          ...point,
          tablePath,
          row: Math.min(cell.endRow - 1, cell.row + point.row - source.row),
          column: Math.min(cell.end - 1, cell.start + point.column - source.start),
        };
    }
    const mappedRow = changes.mapPath([...point.tablePath, point.row])?.[tablePath.length] ?? point.row;
    return {
      ...point,
      tablePath,
      row: Math.min(after.rows.length - 1, mappedRow),
      column: Math.min(after.columns - 1, point.column),
    };
  },
  textScope(table, path, point) {
    if (point.type !== DocSelectionPointType.Text) return undefined;
    const cell = resolveCellPoint(table, path, point);
    return cell && point.path.slice(0, path.length + 2);
  },
  resolveRange(table, path, anchor, head, identity) {
    const a = resolveCellPoint(table, path, anchor),
      b = resolveCellPoint(table, path, head);
    if (!a || !b) return undefined;
    if (
      anchor.type === DocSelectionPointType.Text &&
      head.type === DocSelectionPointType.Text &&
      a.row === b.row &&
      a.column === b.column
    )
      return { ...identity, type: DocSelectionType.Text, anchor, head } as BaseDocSelection;
    const selection: DocTableSelection = {
      ...identity,
      type: DocSelectionType.Table,
      tablePath: path,
      mode:
        anchor.type === DocSelectionPointType.Cell
          ? anchor.mode ?? DocTableSelectionMode.Cells
          : DocTableSelectionMode.Cells,
      anchor: { row: a.row, column: a.column },
      head: { row: b.row, column: b.column },
    };
    return selection;
  },
  readPlainText: tablePlainText,
  boundary(table, path, edge) {
    const grid = resolveDocTableGrid(table);
    if (!grid.rows.length || !grid.columns) return undefined;
    return cellPoint(
      path,
      edge === 'start' ? { row: 0, column: 0 } : { row: grid.rows.length - 1, column: grid.columns - 1 },
    );
  },
};

function tablePlainText(table: RichDocNode): string {
  const grid = resolveDocTableGrid(table);
  function text(node: RichDocNode): string {
    const value: unknown = Reflect.get(node, 'text');
    if (typeof value === 'string') return value;
    return node.content
      .map(text)
      .join(node.content.some((child) => typeof Reflect.get(child, 'text') !== 'string') ? '\n' : '');
  }
  return grid.rows
    .map(({ cells }) => {
      const values = Array<string>(grid.columns).fill('');
      for (const cell of cells) values[cell.start] = text(table.content[cell.row].content[cell.childIndex]);
      return values.join('\t');
    })
    .join('\n');
}
