import { defineDocCommand, defineDocQuery, type DocCommandDefinition } from '@searsuite/sear-assembly-commands';
import {
  DocSelectionType,
  DocTableCellAttribute,
  DocTableNodeType,
  DocTableSelectionMode,
  getPrimaryDocSelection,
  isCollapsed,
  isDocTableSelection,
  isDocTextSelection,
  normalizeDocForEdit,
  resolveDocTableGrid,
  resolveNode,
  type DocNodeRegistry,
  type DocSelectionState,
  type DocTableGridCell,
  type DocTableGrid,
  type DocTableSelection,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { type DocTransaction } from '@searsuite/sear-domain-commands';
import { resolveDocTableSelectionRange } from './DocTableSelection';

/** The shared contextual commands operate on the current logical table selection. */
export const MergeDocTableCellsCommand = defineDocCommand<void>('doc.table.mergeCells');
export const UnmergeDocTableCellsCommand = defineDocCommand<void>('doc.table.unmergeCells');
export const ClearDocTableCellsCommand = defineDocCommand<void>('doc.table.clearCells');

export interface DocTableAction {
  readonly commandId: string;
  readonly label: string;
  readonly enabled: boolean;
}

export interface DocTableActionSelection {
  readonly selection: DocTableSelection;
  readonly actions: readonly DocTableAction[];
}

export const ReadDocTableActionsQuery = defineDocQuery<void, DocTableActionSelection | null>('doc.table.actions.read');

export interface DocTableActionTarget {
  readonly selection: DocTableSelection;
  readonly table: RichDocNode;
  readonly cells: readonly DocTableGridCell[];
  readonly grid: DocTableGrid;
  readonly range: NonNullable<ReturnType<typeof resolveDocTableSelectionRange>>;
  readonly canMerge: boolean;
  readonly canUnmerge: boolean;
}

/** One contextual action contributed by its business plugin during editor setup. */
export interface DocTableActionDefinition {
  readonly command: DocCommandDefinition<void>;
  readonly label: string;
  readonly isEnabled: (target: DocTableActionTarget) => boolean;
}

/** Editor-local action contributions; the Web host only reads their serializable descriptors. */
@Injectable()
export class DocTableActionRegistry {
  public static readonly symbol = Symbol.for('DocTableActionRegistry');
  readonly #actions = new Map<string, DocTableActionDefinition>();
  #sealed = false;

  public register(action: DocTableActionDefinition): void {
    if (this.#sealed) throw new SearError('Doc table actions must be registered during editor setup.');
    if (this.#actions.has(action.command.id))
      throw new SearError('Duplicate Doc table action.', { id: action.command.id });
    this.#actions.set(action.command.id, Object.freeze({ ...action }));
  }

  public seal(): void {
    this.#sealed = true;
  }

  public read(target: DocTableActionTarget): DocTableAction[] {
    return [...this.#actions.values()].map((action) => ({
      commandId: action.command.id,
      label: action.label,
      enabled: action.isEnabled(target),
    }));
  }
}

/** A single cell caret and a single structural selection share the same action target. */
export function resolveDocTableActionTarget(
  document: RichDocNode[],
  state: DocSelectionState,
): DocTableActionTarget | undefined {
  const primary = getPrimaryDocSelection(state);
  if (!primary || state.selections.length !== 1) return undefined;
  let selection: DocTableSelection;
  let grid: DocTableGrid | undefined;
  if (isDocTableSelection(primary)) {
    selection = primary;
  } else if (isDocTextSelection(primary) && !primary.draft && isCollapsed(primary)) {
    const path = primary.head.path;
    // Find the closest table ancestor, so a nested cell cannot target its parent cell.
    let tableDepth = path.length - 1;
    for (; tableDepth > 0; tableDepth--) {
      if (resolveNode(document, path.slice(0, tableDepth))?.type === DocTableNodeType.Table) break;
    }
    if (tableDepth <= 0) return undefined;
    const tablePath = path.slice(0, tableDepth);
    const table = resolveNode(document, tablePath)!;
    grid = resolveDocTableGrid(table);
    const cell = grid.rows[path[tableDepth]]?.cells[path[tableDepth + 1]];
    if (!cell) return undefined;
    const point = { row: cell.row, column: cell.start };
    selection = {
      id: primary.id,
      groupId: primary.groupId,
      type: DocSelectionType.Table,
      tablePath,
      mode: DocTableSelectionMode.Cells,
      anchor: point,
      head: point,
    };
  } else return undefined;

  const table = resolveNode(document, [...selection.tablePath]);
  if (table?.type !== DocTableNodeType.Table) return undefined;
  grid ??= resolveDocTableGrid(table);
  const range = resolveDocTableSelectionRange(selection, table, grid);
  if (!range) return undefined;
  const [start, end] = range.shape;
  const cells = grid.rows
    .slice(start[0], end[0] + 1)
    .flatMap(({ cells }) => cells.filter((cell) => cell.start >= start[1] && cell.start <= end[1]));
  if (!cells.length) return undefined;
  const area = cells.reduce((sum, cell) => sum + (cell.endRow - cell.row) * (cell.end - cell.start), 0);
  return {
    table,
    selection,
    cells,
    range,
    grid,
    canMerge: cells.length > 1 && area === (end[0] - start[0] + 1) * (end[1] - start[1] + 1),
    canUnmerge: cells.some((cell) => cell.endRow - cell.row > 1 || cell.end - cell.start > 1),
  };
}

/** Moves the selected source blocks into the top-left anchor and updates its spans atomically. */
export function mergeDocTableCells(
  transaction: DocTransaction,
  target: DocTableActionTarget,
  nodes: DocNodeRegistry,
): DocTransaction {
  if (!target.canMerge) return transaction;
  const { table, selection, cells, range } = target;
  const [start, end] = range.shape;
  const [anchor, ...covered] = cells;
  const path = [...selection.tablePath, anchor.row, anchor.childIndex];
  const source = table.content[anchor.row].content[anchor.childIndex];
  const content = cells.flatMap((cell) => {
    const blocks = table.content[cell.row].content[cell.childIndex].content;
    return blocks.length === 1 &&
      blocks[0].type === nodes.requireDefaultBlockType() &&
      blocks[0].content.length === 1 &&
      blocks[0].content[0].type === nodes.requireDefaultTextType() &&
      !Object.keys(blocks[0].attrs).length &&
      !Object.keys(blocks[0].content[0].attrs).length &&
      Reflect.get(blocks[0].content[0], 'text') === ''
      ? []
      : blocks;
  });
  for (const cell of [...covered].reverse()) {
    transaction.deleteNode(
      [...selection.tablePath, cell.row, cell.childIndex],
      table.content[cell.row].content[cell.childIndex],
    );
  }
  // Keep the anchor's existing blocks in place when they are already the start of the result.
  const retained =
    content.length && source.content.every((block, index) => block === content[index]) ? source.content.length : 0;
  if (!retained && content.length) {
    for (let index = source.content.length - 1; index >= 0; index--)
      transaction.deleteNode([...path, index], source.content[index]);
  }
  content.slice(retained).forEach((block, index) => transaction.insertNode([...path, retained + index], block));
  if (!content.length && !source.content.length) transaction.insertNode([...path, 0], normalizeDocForEdit([])[0]);
  transaction.updateAttrs(
    path,
    DocTableCellAttribute.RowSpan,
    end[0] - start[0] + 1,
    source.attrs[DocTableCellAttribute.RowSpan],
  );
  transaction.updateAttrs(
    path,
    DocTableCellAttribute.ColumnSpan,
    end[1] - start[1] + 1,
    source.attrs[DocTableCellAttribute.ColumnSpan],
  );
  return transaction;
}

/** Restores each covered logical slot while preserving the content of the merged anchor. */
export function unmergeDocTableCells(
  transaction: DocTransaction,
  target: DocTableActionTarget,
  nodes: DocNodeRegistry,
): DocTransaction {
  if (!target.canUnmerge) return transaction;
  const { table, selection, cells, grid } = target;
  const insertions = new Map<number, number[]>();
  for (const cell of cells) {
    if (cell.endRow - cell.row === 1 && cell.end - cell.start === 1) continue;
    const path = [...selection.tablePath, cell.row, cell.childIndex];
    const source = table.content[cell.row].content[cell.childIndex];
    transaction.updateAttrs(
      path,
      DocTableCellAttribute.RowSpan,
      undefined,
      source.attrs[DocTableCellAttribute.RowSpan],
    );
    transaction.updateAttrs(
      path,
      DocTableCellAttribute.ColumnSpan,
      undefined,
      source.attrs[DocTableCellAttribute.ColumnSpan],
    );
    for (let row = cell.row; row < cell.endRow; row++) {
      const columns = insertions.get(row) ?? [];
      for (let column = cell.start; column < cell.end; column++)
        if (row !== cell.row || column !== cell.start) columns.push(column);
      insertions.set(row, columns);
    }
  }
  for (const [row, columns] of insertions) {
    // Explicitly fill preceding ragged-row gaps when needed to retain the
    // original logical column addresses during source-cell insertion.
    const lastColumn = columns.reduce((last, column) => Math.max(last, column), -1);
    for (const gap of grid.rows[row].gaps)
      for (let column = gap.start; column < gap.end && column < lastColumn; column++) columns.push(column);
    columns
      .sort((a, b) => a - b)
      .forEach((column, inserted) => {
        const next = grid.rows[row].cells.findIndex((cell) => cell.start > column);
        const index = (next < 0 ? grid.rows[row].cells.length : next) + inserted;
        transaction.insertNode(
          [...selection.tablePath, row, index],
          nodes.create({
            type: DocTableNodeType.Cell,
            content: normalizeDocForEdit([]),
          }),
        );
      });
  }
  return transaction;
}
