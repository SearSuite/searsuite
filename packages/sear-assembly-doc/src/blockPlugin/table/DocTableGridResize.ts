import { defineDocCommand, defineDocQuery, type DocCommandResult } from '@searsuite/sear-assembly-commands';
import { DocTransaction } from '@searsuite/sear-domain-commands';
import { RichDocOT } from '@searsuite/sear-domain-ot';
import {
  resolveDocTableGrid,
  type DocNodeRegistry,
  type DocTableGrid,
  type ReadonlyDocNodeSchema,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { isEmptyDocTableBlock } from './DocTableStructure';
import { editDocTableGrid } from './DocTableGridEdit';
import { type DocTableCommandSource } from './TablePlugin';

/** Logical table dimensions, independent of their pixel sizes. */
export interface DocTableGridSize {
  /** Number of logical rows. */
  readonly rows: number;
  /** Number of logical columns. */
  readonly columns: number;
}

/** The dimensions of the committed grid and the smallest size that preserves its nonblank cells. */
export interface DocTableGridSizeBounds extends DocTableGridSize {
  /** Lowest permitted row count before populated bounds would be removed. */
  readonly minimumRows: number;
  /** Lowest permitted column count before populated bounds would be removed. */
  readonly minimumColumns: number;
}

/** Requested grid dimensions and immutable source for a resize transaction. */
export interface ResizeDocTableGridInput extends DocTableCommandSource, DocTableGridSize {
  /** Measured default for a previously implicit column axis when preserving its width. */
  readonly defaultColumnWidth?: number;
  /** Permission to discard content, supplied by the host at gesture release. */
  readonly allowDiscardContent: boolean;
}

/** Changes the table dimensions at its trailing edges in one reversible transaction. */
export const ResizeDocTableGridCommand = defineDocCommand<
  ResizeDocTableGridInput,
  DocCommandResult & {
    readonly applied: boolean;
  }
>('doc.table.resizeGrid');
/** Reads committed dimensions and the minimum bounds that preserve populated cells. */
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
  editDocTableGrid(transaction, table, [tableIndex], grid,
    { index: Math.min(rows, bounds.rows), delta: rows - bounds.rows },
    { index: Math.min(columns, bounds.columns), delta: columns - bounds.columns }, nodes, requested.defaultColumnWidth);
  return { rows, columns };
}
