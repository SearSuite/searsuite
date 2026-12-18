import { DocTableAttribute, type TableAxisCSR } from '@searsuite/sear-domain-doc';
import { ColumnShapeDimensionsCSRMatrix, RowShapeDimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';

it('uses the existing Sheet CSR storage format for persisted Doc table dimensions', () => {
  const attrs = {
    [DocTableAttribute.RowHeights]: {
      shape: [1, 4],
      defaultValue: 32,
      data: [40, 48],
      indices: [0, 2],
      indptr: [1, 3],
    } satisfies TableAxisCSR,
    [DocTableAttribute.ColumnWidths]: {
      shape: [1, 3],
      defaultValue: 120,
      data: [80, 200],
      indices: [0, 2],
      indptr: [1, 2],
    } satisfies TableAxisCSR,
  };
  const rows = attrs[DocTableAttribute.RowHeights];
  const columns = attrs[DocTableAttribute.ColumnWidths];
  const rowSizes = new RowShapeDimensionsCSRMatrix(rows, rows.shape);
  const columnSizes = new ColumnShapeDimensionsCSRMatrix(columns, columns.shape);
  rowSizes.setDefaultValue(rows.defaultValue);
  columnSizes.setDefaultValue(columns.defaultValue);

  expect([0, 1, 2, 3].map((index) => rowSizes.getItem(0, index))).toEqual([32, 40, 32, 48]);
  expect([0, 1, 2].map((index) => columnSizes.getItem(0, index))).toEqual([120, 80, 200]);
});
