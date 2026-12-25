import {
  DocTableNodeType,
  DocTableCellAttribute,
  type DocTableGridCell,
  DocTableCellFormatAttribute,
  normalizeDocForEdit,
  type DocNodeRegistry,
  type ReadonlyDocNodeSchema,
  type RichDocNode,
  type TableAxisCSR,
  type TableAttrs,
} from '@searsuite/sear-domain-doc';
import { CSRMatrix, type DimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';
import { type AxisChange } from '@searsuite/sear-foundation-rect';
import { createTableAxisDimensions } from './createTableAxisDimensions';

/** Converts logical half-open grid bounds to the persisted span attributes. */
export function docTableSpanAttributes(anchor: Pick<DocTableGridCell, 'row' | 'endRow' | 'start' | 'end'>) {
  return [
    [DocTableCellAttribute.RowSpan, anchor.endRow - anchor.row],
    [DocTableCellAttribute.ColumnSpan, anchor.end - anchor.start],
  ] as const;
}

/** A default empty paragraph has no user content. Unknown blocks and formatted content are retained. */
export function isEmptyDocTableBlock(block: ReadonlyDocNodeSchema, nodes: DocNodeRegistry): boolean {
  const text = block.content?.[0];
  return (
    block.type === nodes.requireDefaultBlockType() &&
    block.content?.length === 1 &&
    text?.type === nodes.requireDefaultTextType() &&
    text.text === '' &&
    !Object.keys(block.attrs ?? {}).length &&
    !Object.keys(text.attrs ?? {}).length
  );
}

export function createEmptyDocTableCell(nodes: DocNodeRegistry): RichDocNode {
  return nodes.create({ type: DocTableNodeType.Cell, content: normalizeDocForEdit([]) });
}

/** Serializes the existing one-row dimension matrix into a persisted table axis. */
function tableAxisData(matrix: DimensionsCSRMatrix, defaultValue: number): TableAxisCSR {
  return { shape: [1, matrix.shape[1]], defaultValue, ...matrix.toCSRData() };
}

/** Projects a contiguous range of the one-row CSR axis, extending with defaults when necessary. */
export function sliceDocTableAxis(
  axis: TableAxisCSR | undefined,
  start: number,
  end: number,
): TableAxisCSR | undefined {
  if (!axis) return undefined;
  const matrix = createTableAxisDimensions(axis, axis.shape[1], axis.defaultValue);
  const tail = Math.min(matrix.shape[1], end + 1);
  if (tail < matrix.shape[1]) matrix.deleteColumns(tail, matrix.shape[1] - tail);
  const prefix = Math.min(start, matrix.shape[1]);
  if (prefix > 0) matrix.deleteColumns(0, prefix);
  resizeAxisLength(matrix, end - start + 1);
  return tableAxisData(matrix, axis.defaultValue);
}

/** Applies the same sparse structural operations used by Sheet dimension matrices. */
export function editDocTableAxis(axis: TableAxisCSR, count: number, change: AxisChange): TableAxisCSR {
  const matrix = createTableAxisDimensions(axis, axis.shape[1], axis.defaultValue);
  // Normalize the persisted extent against the current logical grid before applying its edit.
  resizeAxisLength(matrix, count);
  if (change.delta > 0) matrix.addEmptyColumns(change.index, change.delta);
  else if (change.delta < 0) matrix.deleteColumns(change.index, -change.delta);
  return tableAxisData(matrix, axis.defaultValue);
}

/** Applies the same column swaps as the Sheet dimension owner to the persisted one-row axis. */
export function reorderDocTableAxis(axis: TableAxisCSR, count: number, swaps: readonly [number, number][]): TableAxisCSR {
  const matrix = createTableAxisDimensions(axis, axis.shape[1], axis.defaultValue);
  resizeAxisLength(matrix, count);
  for (const [from, to] of swaps) matrix.swapColumn(from, to);
  return tableAxisData(matrix, axis.defaultValue);
}

function resizeAxisLength(matrix: DimensionsCSRMatrix, count: number): void {
  const previous = matrix.shape[1];
  if (count > previous) matrix.addEmptyColumns(previous, count - previous);
  else if (count < previous) matrix.deleteColumns(count, previous - count);
}

/** Repositions only explicit formatting, using the same logical indexes as the grid edit. */
export function projectDocTableCellFormats(
  attrs: TableAttrs,
  before: [number, number],
  after: [number, number],
  projectRow: (row: number) => number | undefined,
  projectColumn: (column: number) => number | undefined,
) {
  return Object.values(DocTableCellFormatAttribute).flatMap((attribute) => {
    const previous = attrs[attribute];
    if (!previous) return [];
    const entries: [number, number, unknown][] = [];
    new CSRMatrix(previous, before).forEachStored((value, row, column) => {
      const nextRow = projectRow(row);
      const nextColumn = projectColumn(column);
      if (nextRow !== undefined && nextColumn !== undefined)
        entries.push([nextRow, nextColumn, value]);
    });
    entries.sort(([leftRow, leftColumn], [rightRow, rightColumn]) => leftRow - rightRow || leftColumn - rightColumn);
    const next = entries.length ? CSRMatrix.fromRowEntries(after, entries).toCSRData() : undefined;
    return [{ attribute, previous, next }];
  });
}
