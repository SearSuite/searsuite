import { defineDocCommand, defineDocQuery, type SheetRangeInput } from '@searsuite/sear-assembly-commands';
import { SheetVerticalAlignment } from '@searsuite/sear-domain-cell-types';
import { DocTableCellAttribute, DocTableCellFormatAttribute, type DocSelectionAttributeUpdate, type TableAttrs } from '@searsuite/sear-domain-doc';
import { CSRMatrix } from '@searsuite/sear-domain-matrix';
import { MatrixOTActionName, createUpdateCellOTOperation, type UpdateCellOTOperation } from '@searsuite/sear-domain-ot';
import { type CSRMatrixData } from '@searsuite/sear-foundation-common';
import { createSetRangeVerticalAlignmentOperations } from '@searsuite/sear-plugin-alignment';
import { CellBorderMatrix, createSetRangeCellBorderOperations, type SheetBorderPreset, type SheetBorderStroke, type SheetCellBorder } from '@searsuite/sear-plugin-cell-border';
import { createSetRangeCellFillOperations, SheetCellFillPlugin, type SheetCellFill } from '@searsuite/sear-plugin-cell-fill';
import { type DocTableActionTarget } from './DocTableActions';

/** Formats the current table selection using the same plans as Sheet. */
export type DocTableCellFormatInput =
  | { readonly attribute: DocTableCellFormatAttribute.Fill; readonly fill: SheetCellFill | null }
  | { readonly attribute: DocTableCellFormatAttribute.Border; readonly preset: SheetBorderPreset; readonly stroke: SheetBorderStroke }
  | { readonly attribute: DocTableCellFormatAttribute.VerticalAlignment; readonly alignment: SheetVerticalAlignment };

export const FormatDocTableCellsCommand = defineDocCommand<DocTableCellFormatInput>('doc.table.formatCells');
export const ReadDocTableCellAlignmentQuery = defineDocQuery<SheetVerticalAlignment | undefined, SheetVerticalAlignment | undefined>('doc.table.cellAlignment.read');
export { SheetVerticalAlignment, type SheetCellFill, type SheetBorderPreset, type SheetBorderStroke };

export function readDocTableCellAlignment(target: DocTableActionTarget, defaultAlignment: SheetVerticalAlignment): SheetVerticalAlignment | undefined {
  const matrix = new CSRMatrix<SheetVerticalAlignment>(
    (target.table.attrs as TableAttrs)[DocTableCellFormatAttribute.VerticalAlignment] as CSRMatrixData<SheetVerticalAlignment> | undefined,
    [target.grid.rows.length, target.grid.columns],
  );
  const first = target.cells[0];
  if (!first) return undefined;
  const value = matrix.getItem(first.row, first.start) ?? defaultAlignment;
  return target.cells.every(({ row, start }) => (matrix.getItem(row, start) ?? defaultAlignment) === value)
    ? value : undefined;
}

/** Removes the native cell-local fallback when a sparse owner takes responsibility for its fill. */
export function clearDocTableLocalFill(table: DocTableActionTarget['table'], path: readonly number[],
  cell: DocTableActionTarget['cells'][number]): DocSelectionAttributeUpdate | undefined {
  const attribute = DocTableCellAttribute.BackgroundColor;
  if (table.content[cell.row].content[cell.childIndex].attrs[attribute] === undefined) return undefined;
  return { path: [...path, cell.row, cell.childIndex], attribute, value: undefined };
}

/** Plans one attribute replacement from the current stored values. Unset entries stay sparse. */
export function planDocTableCellFormat(target: DocTableActionTarget, input: DocTableCellFormatInput) {
  const shape: [number, number] = [target.grid.rows.length, target.grid.columns];
  const previous = (target.table.attrs as TableAttrs)[input.attribute];
  const [anchor, focus] = target.range.shape;
  const range: SheetRangeInput = { anchor, focus };
  const dimensions = { getRowCount: () => shape[0], getColumnCount: () => shape[1] };
  let operations: readonly UpdateCellOTOperation<unknown>[];
  switch (input.attribute) {
    case DocTableCellFormatAttribute.Fill: {
      const matrix = new CSRMatrix(previous as CSRMatrixData<SheetCellFill> | undefined, shape);
      operations = createSetRangeCellFillOperations({ fills: [{ ...range, fill: input.fill }] }, {
        ...dimensions, target: SheetCellFillPlugin.pluginKey, readCellFill: matrix.getItem.bind(matrix),
      });
      break;
    }
    case DocTableCellFormatAttribute.Border:
      operations = createSetRangeCellBorderOperations({ borders: [{ ...range, preset: input.preset, stroke: input.stroke }] },
        new CellBorderMatrix(previous as CSRMatrixData<SheetCellBorder | null> | undefined, shape));
      break;
    case DocTableCellFormatAttribute.VerticalAlignment: {
      const matrix = new CSRMatrix(previous as CSRMatrixData<SheetVerticalAlignment> | undefined, shape);
      operations = createSetRangeVerticalAlignmentOperations({ alignments: [{ ...range, verticalAlignment: input.alignment }] }, {
        ...dimensions, readCellVerticalAlignment: matrix.getItem.bind(matrix),
      }, null);
      break;
    }
    default:
      return undefined;
  }
  return planDocTableFormatUpdates(previous, shape, operations);
}

/** Applies sparse owner deltas to an isolated copy for a single Doc attribute update. */
export function planDocTableFormatUpdates(previous: CSRMatrixData<unknown> | undefined, shape: [number, number],
  operations: readonly UpdateCellOTOperation<unknown>[]) {
  const updates = operations.filter(({ [MatrixOTActionName.UpdateCell]: { value, prev } }) => value !== prev);
  if (!updates.length) return undefined;
  const next = new CSRMatrix(previous && { data: [...previous.data], indices: previous.indices, indptr: [...previous.indptr] }, shape);
  if (!next.tryApplyCellUpdates(updates)) {
    for (const operation of updates) {
      const [row, column] = operation.p;
      const { value } = operation[MatrixOTActionName.UpdateCell];
      if (value === null) next.removeItem(row, column);
      else next.addItem(row, column, value);
    }
  }
  const data = next.toCSRData();
  return { previous, data: data.data.length ? data : undefined };
}

/** Converts differing explicit cells to owner operations for a retained Sheet projection. */
export function diffDocTableCellFormat(previous: CSRMatrixData<unknown> | undefined, next: CSRMatrixData<unknown> | undefined,
  shape: [number, number]): UpdateCellOTOperation<unknown>[] {
  if (previous === next) return [];
  const before = new CSRMatrix(previous, shape);
  const after = new CSRMatrix(next, shape);
  const updates: UpdateCellOTOperation<unknown>[] = [];
  before.forEachStored((value, row, column) => {
    const current = after.getItem(row, column);
    if (value !== current && JSON.stringify(value) !== JSON.stringify(current))
      updates.push(createUpdateCellOTOperation([row, column], current, value));
  });
  after.forEachStored((value, row, column) => {
    if (before.getItem(row, column) === null) updates.push(createUpdateCellOTOperation([row, column], value, null));
  });
  return updates;
}
