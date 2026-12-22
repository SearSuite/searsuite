import { DocTransaction } from '@searsuite/sear-domain-commands';
import {
  DocNodeRegistry,
  DocTableCellAttribute,
  DocTableNodeType,
  type RichDocNode,
  registerTableDocNodes,
  resolveDocTableGrid,
} from '@searsuite/sear-domain-doc';
import { RichDocOT, RichDocOTActionName } from '@searsuite/sear-domain-ot';
import { readDocTableGridSize, resizeDocTableGrid } from '../src/blockPlugin/table/DocTableGridResize';

const nodes = new DocNodeRegistry();
registerTableDocNodes(nodes);
const cell = (text = '', attrs = {}) =>
  nodes.create({
    type: DocTableNodeType.Cell,
    attrs,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  });
const row = (...content: ReturnType<typeof cell>[]) => nodes.create({ type: DocTableNodeType.Row, content });
const axis = (count: number) => ({
  shape: [1, count],
  defaultValue: 32,
  data: [40, 60],
  indices: [0, 2],
  indptr: [0, count - 1],
});
const fixture = () =>
  nodes.create({
    type: DocTableNodeType.Table,
    attrs: {
      rows: 3,
      columns: 4,
      rowHeights: axis(3),
      columnWidths: axis(4),
    },
    content: [
      row(
        cell('merged', { [DocTableCellAttribute.RowSpan]: 2, [DocTableCellAttribute.ColumnSpan]: 2 }),
        cell(),
        cell(),
      ),
      row(cell(), cell()),
      row(cell(), cell(), cell(), cell('preserve')),
    ],
  });
function resize(table: ReturnType<typeof fixture>, rows: number, columns: number, allowDiscardContent: boolean) {
  const transaction = new DocTransaction();
  resizeDocTableGrid(transaction, table, 0, { rows, columns }, allowDiscardContent, nodes);
  const operations = transaction.steps.flatMap((step) => step.ops);
  const result = RichDocOT.applyCopyOnWrite({ type: 'doc', content: [table] }, operations, (schema) =>
    nodes.createShallow(schema),
  ).content![0] as RichDocNode;
  return { result, operations };
}

describe('Doc table grid resize', () => {
  it('protects nonblank trailing rows and columns and only commits if release permits deletion', () => {
    const table = fixture();
    expect(readDocTableGridSize(table, nodes)).toEqual({ rows: 3, columns: 4, minimumRows: 3, minimumColumns: 4 });
    expect(resize(table, 1, 1, false).operations).toEqual([]);
    const { result, operations } = resize(table, 1, 1, true);
    expect(resolveDocTableGrid(result).columns).toBe(1);
    expect(result.content).toHaveLength(1);
    expect(result.content[0].content[0].attrs).toEqual({});
    expect(result.content[0].content[0].content).toEqual(table.content[0].content[0].content);
    expect(result.attrs).toMatchObject({
      rows: 1,
      columns: 1,
      rowHeights: { shape: [1, 1], data: [40], indptr: [0], indices: [0, 1] },
      columnWidths: { shape: [1, 1], data: [40], indptr: [0], indices: [0, 1] },
    });
    expect(
      operations.every(
        (operation) =>
          operation.p.length > 1 &&
          !(RichDocOTActionName.NodeInsert in operation && RichDocOTActionName.NodeDelete in operation),
      ),
    ).toBe(true);
  });

  it('appends cells and rows while retaining existing nodes, spans and sparse overrides', () => {
    const table = fixture();
    const { result } = resize(table, 5, 6, false);
    const grid = resolveDocTableGrid(result);
    expect(grid.rows.map((entry) => entry.end)).toEqual([6, 6, 6, 6, 6]);
    expect(grid.rows[0].cells[0]).toMatchObject({ end: 2, endRow: 2 });
    expect(result.content[0].content[0]).toBe(table.content[0].content[0]);
    expect(result.attrs).toMatchObject({
      rows: 5,
      columns: 6,
      rowHeights: { ...axis(3), shape: [1, 5] },
      columnWidths: { ...axis(4), shape: [1, 6] },
    });
    expect(resize(result, 3, 4, false).result).toEqual(table);
  });

  it('fills trailing gaps before a carried span and preserves the logical columns when growing or shrinking', () => {
    const table = nodes.create({
      type: DocTableNodeType.Table,
      content: [row(cell(), cell(), cell('anchor', { [DocTableCellAttribute.RowSpan]: 2 })), row()],
    });
    const { result } = resize(table, 3, 4, false);
    expect(resolveDocTableGrid(result).rows[1].cells.map((entry) => entry.start)).toEqual([0, 1, 3]);
    expect(resolveDocTableGrid(result).rows[1].end).toBe(4);
    const shrunk = resize(table, 2, 2, true).result;
    expect(resolveDocTableGrid(shrunk).rows.map((entry) => entry.end)).toEqual([2, 2]);
  });

  it('preserves a measured implicit column width when changing the logical column count', () => {
    const table = nodes.create({ type: DocTableNodeType.Table, content: [row(cell('A'), cell('B'))] });
    const transaction = new DocTransaction();
    resizeDocTableGrid(transaction, table, 0, { rows: 1, columns: 3, defaultColumnWidth: 100 }, false, nodes);
    const result = RichDocOT.applyCopyOnWrite({ type: 'doc', content: [table] }, transaction.steps.flatMap((step) => step.ops), (schema) => nodes.createShallow(schema)).content![0];
    expect(result.attrs?.['columnWidths']).toEqual({ shape: [1, 3], defaultValue: 100, data: [], indptr: [], indices: [0, 0] });
  });

  it.each([0, -1, 1.5, Infinity, NaN])('rejects invalid requested counts %s', (size) => {
    expect(resize(fixture(), size, 3, true).operations).toEqual([]);
  });
});
