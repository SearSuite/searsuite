import {
  DocNodeRegistry,
  DocTableAttribute,
  DocTableCellAttribute,
  DocTableNodeType,
  readTableCellSpan,
  TableNode,
  type TableSchema,
} from '../src';

it('persists a merged rectangle as one cell and keeps a fully covered row in the table', () => {
  const schema: TableSchema = {
    type: DocTableNodeType.Table,
    attrs: {
      [DocTableAttribute.Rows]: 2,
      [DocTableAttribute.Columns]: 2,
      [DocTableAttribute.RowHeights]: { shape: [1, 2], defaultValue: 32, data: [40], indices: [0, 1], indptr: [1] },
      [DocTableAttribute.ColumnWidths]: { shape: [1, 2], defaultValue: 120, data: [80], indices: [0, 1], indptr: [1] },
    },
    content: [
      {
        type: DocTableNodeType.HeaderRow,
        content: [
          {
            type: DocTableNodeType.Cell,
            attrs: {
              [DocTableCellAttribute.RowSpan]: 2,
              [DocTableCellAttribute.ColumnSpan]: 2,
              backgroundColor: '#fff',
            },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Merged cell' }] }],
          },
        ],
      },
      { type: DocTableNodeType.Row, content: [] },
    ],
  };
  const table = new TableNode(schema);
  const persisted: TableSchema = JSON.parse(JSON.stringify(table));
  const restored = new DocNodeRegistry().create(persisted);

  expect(persisted).toMatchObject({
    type: 'table',
    attrs: {
      rows: 2,
      columns: 2,
      rowHeights: { shape: [1, 2], defaultValue: 32, data: [40], indices: [0, 1], indptr: [1] },
      columnWidths: { shape: [1, 2], defaultValue: 120, data: [80], indices: [0, 1], indptr: [1] },
    },
    content: [
      { type: 'tableHeader', content: [{ type: 'tableCell', attrs: { rowspan: 2, colspan: 2 } }] },
      { type: 'tableRow', content: [] },
    ],
  });
  expect(restored.attrs).toEqual(schema.attrs);
  expect(DocNodeRegistry.create(persisted).attrs).toEqual(schema.attrs);
  expect(restored.content.map((row) => row.content.length)).toEqual([1, 0]);
  const anchor = restored.content[0].content[0];
  expect(readTableCellSpan(anchor.attrs)).toEqual({ rowspan: 2, colspan: 2 });
  expect(anchor.attrs['backgroundColor']).toBe('#fff');
  expect(anchor.content[0].content[0]).toMatchObject({ type: 'text', text: 'Merged cell' });
});

it('reads omitted spans as one without adding fields to existing cells', () => {
  const cell = DocNodeRegistry.create({ type: DocTableNodeType.Cell, attrs: { backgroundColor: '#fff' } });

  expect(readTableCellSpan(cell.attrs)).toEqual({ rowspan: 1, colspan: 1 });
  expect(cell.attrs).toEqual({ backgroundColor: '#fff' });
  expect(readTableCellSpan({ [DocTableCellAttribute.ColumnSpan]: 3 })).toEqual({ rowspan: 1, colspan: 3 });
});

it.each([
  [DocTableCellAttribute.RowSpan, 0],
  [DocTableCellAttribute.RowSpan, 1.5],
  [DocTableCellAttribute.RowSpan, Number.MAX_SAFE_INTEGER + 1],
  [DocTableCellAttribute.ColumnSpan, -2],
  [DocTableCellAttribute.ColumnSpan, '2'],
])('rejects invalid %s %p through both built-in node factories', (attribute, value) => {
  const schema = { type: DocTableNodeType.Cell, attrs: { [attribute]: value } };

  expect(() => DocNodeRegistry.create(schema)).toThrow(`${attribute} must be a positive safe integer`);
  expect(() => new DocNodeRegistry().create(schema)).toThrow(`${attribute} must be a positive safe integer`);
});
