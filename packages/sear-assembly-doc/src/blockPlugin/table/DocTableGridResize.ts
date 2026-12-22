import { defineDocCommand, defineDocQuery, type DocCommandResult } from '@searsuite/sear-assembly-commands';
import { DocTransaction, createDocSelectionOTStep } from '@searsuite/sear-domain-commands';
import { RichDocOT } from '@searsuite/sear-domain-ot';
import {
  DocTableAttribute,
  DocTableCellAttribute,
  DocTableNodeType,
  resolveDocTableGrid,
  type DocNodeRegistry,
  type DocTableGrid,
  type ReadonlyDocNodeSchema,
  type RichDocNode,
  type TableAttrs,
} from '@searsuite/sear-domain-doc';
import { createEmptyDocTableCell, isEmptyDocTableBlock, sliceDocTableAxis } from './DocTableStructure';
import { type DocTableCommandSource } from './TablePlugin';

/** Logical table dimensions, independent of their pixel sizes. */
export interface DocTableGridSize {
  readonly rows: number;
  readonly columns: number;
}

/** The dimensions of the committed grid and the smallest size that preserves its nonblank cells. */
export interface DocTableGridSizeBounds extends DocTableGridSize {
  readonly minimumRows: number;
  readonly minimumColumns: number;
}

export interface ResizeDocTableGridInput extends DocTableCommandSource, DocTableGridSize {
  /** Measured default for a previously implicit column axis when preserving its width. */
  readonly defaultColumnWidth?: number;
  /** Permission to discard content, supplied by the host at gesture release. */
  readonly allowDiscardContent: boolean;
}

export const ResizeDocTableGridCommand = defineDocCommand<
  ResizeDocTableGridInput,
  DocCommandResult & {
    readonly applied: boolean;
  }
>('doc.table.resizeGrid');
export const ReadDocTableGridSizeQuery = defineDocQuery<{ readonly tableIndex: number }, DocTableGridSizeBounds | null>(
  'doc.table.gridSize.read',
);

/** Projects the requested grid from its committed source without publishing document changes. */
export const PreviewDocTableGridQuery = defineDocQuery<ResizeDocTableGridInput, RichDocNode | null>(
  'doc.table.gridSize.preview',
);

/** Uses the same operation plan as the commit command on a detached single-table root. */
export function previewDocTableGrid(
  table: RichDocNode,
  input: ResizeDocTableGridInput,
  nodes: DocNodeRegistry,
): RichDocNode | null {
  const transaction = new DocTransaction();
  if (!resizeDocTableGrid(transaction, table, 0, input, input.allowDiscardContent === true, nodes)) return null;
  const operations = transaction.steps.flatMap((step) => step.ops);
  return RichDocOT.applyCopyOnWrite({ type: 'doc', content: [table] }, operations, (schema) => schema)
    .content![0] as RichDocNode;
}

/** Reads the original logical shape and the minimum dimensions that preserve populated cells. */
export function readDocTableGridSize(
  table: ReadonlyDocNodeSchema,
  nodes: DocNodeRegistry,
  grid: DocTableGrid = resolveDocTableGrid(table),
): DocTableGridSizeBounds {
  let minimumRows = 1,
    minimumColumns = 1;
  for (const row of grid.rows)
    for (const cell of row.cells) {
      const content = table.content?.[cell.row]?.content?.[cell.childIndex]?.content ?? [];
      if (content.every((block) => isEmptyDocTableBlock(block, nodes))) continue;
      minimumRows = Math.max(minimumRows, cell.endRow);
      minimumColumns = Math.max(minimumColumns, cell.end);
    }
  return { rows: grid.rows.length, columns: grid.columns, minimumRows, minimumColumns };
}

/** Computes the same permissible target for a preview and for the final command. */
export function constrainDocTableGridSize(
  size: DocTableGridSize,
  bounds: DocTableGridSizeBounds,
  allowDiscardContent: boolean,
): DocTableGridSize {
  return {
    rows: Math.max(allowDiscardContent ? 1 : bounds.minimumRows, size.rows),
    columns: Math.max(allowDiscardContent ? 1 : bounds.minimumColumns, size.columns),
  };
}

/** Appends only changed row, cell, span and dimension operations to the owning Doc transaction. */
export function resizeDocTableGrid(
  transaction: DocTransaction,
  table: RichDocNode,
  tableIndex: number,
  requested: DocTableGridSize & Pick<ResizeDocTableGridInput, 'defaultColumnWidth'>,
  allowDiscardContent: boolean,
  nodes: DocNodeRegistry,
): DocTableGridSize | undefined {
  if (
    ![requested.rows, requested.columns].every((count) => Number.isSafeInteger(count) && count >= 1) ||
    !Number.isSafeInteger(requested.rows * requested.columns) ||
    (requested.defaultColumnWidth !== undefined &&
      (!Number.isFinite(requested.defaultColumnWidth) || requested.defaultColumnWidth <= 0))
  )
    return;
  const grid = resolveDocTableGrid(table);
  const bounds = readDocTableGridSize(table, nodes, grid);
  const { rows, columns } = constrainDocTableGridSize(requested, bounds, allowDiscardContent);
  if (rows === bounds.rows && columns === bounds.columns) return;
  const path = [tableIndex];
  const edits = new DocTransaction();
  // Shrink existing anchors before extending the tail. The logical grid keeps merged coverage separate from physical children.
  for (let row = bounds.rows - 1; row >= rows; row--) edits.deleteNode([...path, row], table.content[row]);
  for (let row = 0; row < Math.min(rows, bounds.rows); row++) {
    const placement = grid.rows[row];
    const source = table.content[row];
    let retained = source.content.length;
    let lastAnchorEnd = 0;
    for (const cell of [...placement.cells].reverse()) {
      const cellPath = [...path, row, cell.childIndex];
      const node = source.content[cell.childIndex];
      if (cell.start >= columns) {
        edits.deleteNode(cellPath, node);
        retained--;
        continue;
      }
      lastAnchorEnd = Math.max(lastAnchorEnd, Math.min(columns, cell.end));
      const rowSpan = Math.min(rows, cell.endRow) - row;
      const columnSpan = Math.min(columns, cell.end) - cell.start;
      const prevRowSpan = node.attrs[DocTableCellAttribute.RowSpan];
      const prevColumnSpan = node.attrs[DocTableCellAttribute.ColumnSpan];
      // Clip a span at a shortened boundary, and keep previously clipped spans from growing into newly appended rows.
      if ((prevRowSpan ?? 1) !== rowSpan)
        edits.updateAttrs(cellPath, DocTableCellAttribute.RowSpan, rowSpan > 1 ? rowSpan : undefined, prevRowSpan);
      if ((prevColumnSpan ?? 1) !== columnSpan)
        edits.updateAttrs(
          cellPath,
          DocTableCellAttribute.ColumnSpan,
          columnSpan > 1 ? columnSpan : undefined,
          prevColumnSpan,
        );
    }
    // Fill uncovered slots after the last retained anchor, including gaps before carried spans.
    // Inserting a cell after an earlier anchor otherwise lands in the first such gap.
    for (const gap of [...placement.gaps, { start: placement.end, end: columns }]) {
      for (let column = Math.max(lastAnchorEnd, gap.start); column < Math.min(columns, gap.end); column++) {
        edits.insertNode([...path, row, retained++], createEmptyDocTableCell(nodes));
      }
    }
  }
  for (let row = bounds.rows; row < rows; row++) {
    edits.insertNode(
      [...path, row],
      nodes.create({
        type: DocTableNodeType.Row,
        content: Array.from({ length: columns }, () => createEmptyDocTableCell(nodes)),
      }),
    );
  }
  const attrs = table.attrs as TableAttrs;
  if (attrs[DocTableAttribute.Rows] !== rows)
    edits.updateAttrs(path, DocTableAttribute.Rows, rows, attrs[DocTableAttribute.Rows]);
  if (attrs[DocTableAttribute.Columns] !== columns)
    edits.updateAttrs(path, DocTableAttribute.Columns, columns, attrs[DocTableAttribute.Columns]);
  for (const [attribute, count, previousCount] of [
    [DocTableAttribute.RowHeights, rows, bounds.rows],
    [DocTableAttribute.ColumnWidths, columns, bounds.columns],
  ] as const) {
    const previous = attrs[attribute];
    if (previous && count !== previousCount)
      edits.updateAttrs(path, attribute, sliceDocTableAxis(previous, 0, count - 1), previous);
  }
  if (
    !attrs[DocTableAttribute.ColumnWidths] &&
    columns !== bounds.columns &&
    requested.defaultColumnWidth !== undefined
  ) {
    edits.updateAttrs(
      path,
      DocTableAttribute.ColumnWidths,
      { shape: [1, columns], defaultValue: requested.defaultColumnWidth, data: [], indptr: [], indices: [0, 0] },
      undefined,
    );
  }
  transaction.addStep(createDocSelectionOTStep(edits.steps.flatMap((step) => step.ops)));
  return { rows, columns };
}
