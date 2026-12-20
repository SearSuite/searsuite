import { convertDocTableToSheet } from '@searsuite/sear-assembly-doc';
import { DocTableAttribute, DocTableCellAttribute, DocTableNodeType, type TableAxisCSR, type TableSchema } from '@searsuite/sear-domain-doc';
import { ColumnShapeDimensionsCSRMatrix, RowShapeDimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';
import { createDocEmbeddedSearCoreEditor } from '../src/sheet/embedded/createDocEmbeddedSearCoreEditor';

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

  const table: TableSchema = {
    type: DocTableNodeType.Table,
    attrs,
    content: [
      ...Array.from({ length: 3 }, () => ({
        type: DocTableNodeType.Row as const,
        content: Array.from({ length: 3 }, () => ({ type: DocTableNodeType.Cell as const })),
      })),
      {
        type: DocTableNodeType.Row,
        content: [
          { type: DocTableNodeType.Cell, attrs: { [DocTableCellAttribute.ColumnSpan]: 2 } },
          { type: DocTableNodeType.Cell },
        ],
      },
    ],
  };
  const projection = convertDocTableToSheet(table);
  expect(createDocEmbeddedSearCoreEditor(projection).getSize()).toEqual({ width: 450, height: 176 });
  expect(createDocEmbeddedSearCoreEditor(projection).getSize(300)).toEqual({ width: 300, height: 188 });
  const defaultProjection = convertDocTableToSheet({ type: table.type, content: table.content ?? [] });
  expect(createDocEmbeddedSearCoreEditor(defaultProjection).getSize()).toEqual({ width: 350, height: 120 });
  expect(attrs[DocTableAttribute.RowHeights].data).toEqual([40, 48]);
  expect(attrs[DocTableAttribute.ColumnWidths].data).toEqual([80, 200]);
});
