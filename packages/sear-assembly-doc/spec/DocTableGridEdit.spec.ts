import { createAxisReorderPlan, type SheetMoveAxisInput } from '@searsuite/sear-assembly-commands';
import { SheetMergeStructureMoveError } from '@searsuite/sear-plugin-cell-merge';
import { DocTransaction } from '@searsuite/sear-domain-commands';
import { DocNodeRegistry, DocTableCellAttribute, DocTableNodeType, type RichDocNode, registerTableDocNodes, resolveDocTableGrid, paraText } from '@searsuite/sear-domain-doc';
import { RichDocOT, RichDocOTActionName } from '@searsuite/sear-domain-ot';
import { type AxisChange } from '@searsuite/sear-foundation-rect';
import { editDocTableGrid, moveDocTableGrid } from '../src/blockPlugin/table/DocTableGridEdit';
import { sliceDocTableAxis } from '../src/blockPlugin/table/DocTableStructure';
import { type TableAxisCSR } from '@searsuite/sear-domain-doc';

const nodes = new DocNodeRegistry();
registerTableDocNodes(nodes);
const cell = (text: string, attrs = {}) => nodes.create({ type: DocTableNodeType.Cell, attrs,
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const row = (...content: RichDocNode[]) => nodes.create({ type: DocTableNodeType.Row, content });
const axis = (count: number) => ({ shape: [1, count], defaultValue: 32, data: [40, 60], indices: [0, 2], indptr: [1, count - 1] });
function fixture() {
  return nodes.create({ type: DocTableNodeType.Table, attrs: { rows: 4, columns: 4, rowHeights: axis(4), columnWidths: axis(4) }, content: [
    row(cell('A'), cell('B'), cell('C'), cell('D')),
    row(cell('E'), cell('merge', { [DocTableCellAttribute.RowSpan]: 2, [DocTableCellAttribute.ColumnSpan]: 2 }), cell('H')),
    row(cell('I'), cell('L')),
    row(cell('M'), cell('N'), cell('O'), cell('P')),
  ] });
}
const unchanged = { index: 0, delta: 0 };
function edit(table: RichDocNode, rows: AxisChange, columns: AxisChange) {
  const transaction = new DocTransaction();
  editDocTableGrid(transaction, table, [0], resolveDocTableGrid(table), rows, columns, nodes);
  const operations = transaction.steps.flatMap((step) => step.ops);
  expect(transaction.steps).toHaveLength(1);
  expect(operations.every((operation) => operation.p.length > 1 && !(RichDocOTActionName.NodeInsert in operation && RichDocOTActionName.NodeDelete in operation))).toBe(true);
  return RichDocOT.applyCopyOnWrite({ type: 'doc', content: [table] }, operations, (schema) => nodes.createShallow(schema)).content![0] as RichDocNode;
}
const texts = (table: RichDocNode) => table.content.map((row) => row.content.map((cell) => paraText(cell.content[0])));

describe('Doc table logical axis edits', () => {
  it('inserts multiple rows and columns through a merge and shifts sparse overrides', () => {
    const table = fixture();
    const result = edit(table, { index: 2, delta: 2 }, { index: 2, delta: 2 });
    expect(texts(result)).toEqual([
      ['A', 'B', '', '', 'C', 'D'], ['E', 'merge', 'H'], ['', ''], ['', ''], ['I', 'L'], ['M', 'N', '', '', 'O', 'P'],
    ]);
    expect(resolveDocTableGrid(result).rows.map((row) => row.end)).toEqual([6, 6, 6, 6, 6, 6]);
    expect(result.content[1].content[1].attrs).toEqual({ rowspan: 4, colspan: 4 });
    expect(result.content[0].content[0]).toBe(table.content[0].content[0]);
    expect(result.attrs).toMatchObject({ rows: 6, columns: 6,
      rowHeights: { shape: [1, 6], indptr: [1, 5], data: [40, 60] },
      columnWidths: { shape: [1, 6], indptr: [1, 5], data: [40, 60] } });
  });

  it('moves the surviving merged anchor when its source row is deleted and clips its column span', () => {
    const result = edit(fixture(), { index: 1, delta: -1 }, { index: 1, delta: -1 });
    expect(texts(result)).toEqual([['A', 'C', 'D'], ['I', 'merge', 'L'], ['M', 'O', 'P']]);
    expect(result.content[1].content[1].attrs).toEqual({});
    expect(resolveDocTableGrid(result).rows.map((row) => row.end)).toEqual([3, 3, 3]);
    expect(result.attrs).toMatchObject({ rows: 3, columns: 3,
      rowHeights: { shape: [1, 3], indptr: [2], data: [60], indices: [0, 1] },
      columnWidths: { shape: [1, 3], indptr: [2], data: [60], indices: [0, 1] } });
  });

  it('inserts at outer boundaries without extending a merge and handles ragged rows', () => {
    const table = nodes.create({ type: DocTableNodeType.Table, content: [
      row(cell('A'), cell('B', { rowspan: 2 }), cell('C')), row(cell('D', { colspan: 2 })),
    ] });
    const result = edit(table, { index: 0, delta: 1 }, { index: 1, delta: 1 });
    expect(resolveDocTableGrid(result).rows.map((row) => row.end)).toEqual([5, 5, 5]);
    expect(resolveDocTableGrid(result).rows[2].cells.find((entry) => entry.end - entry.start === 2)).toMatchObject({ start: 3, end: 5 });
    expect(result.content[1].content[2].attrs).toEqual({ rowspan: 2 });
    expect(texts(result)).toEqual([['', '', '', '', ''], ['A', '', 'B', 'C', ''], ['', '', 'D']]);
  });

  it('uses matrix operations to slice dimensions and extend missing implicit widths', () => {
    const source: TableAxisCSR = { shape: [1, 4], defaultValue: 32, data: [40, 60], indices: [0, 2], indptr: [1, 3] };
    expect(sliceDocTableAxis(source, 1, 5)).toEqual({ shape: [1, 5], defaultValue: 32, data: [40, 60], indices: [0, 2], indptr: [0, 2] });
    expect(sliceDocTableAxis(source, 5, 6)).toEqual({ shape: [1, 2], defaultValue: 32, data: [], indices: [0, 0], indptr: [] });
    expect(source.indptr).toEqual([1, 3]);
    const table = fixture();
    table.attrs['columnWidths'] = { shape: [1, 2], defaultValue: 32, data: [40], indices: [0, 1], indptr: [1] };
    const result = edit(table, unchanged, { index: 3, delta: 2 });
    expect(result.attrs['columnWidths']).toEqual({ shape: [1, 6], defaultValue: 32, data: [40], indices: [0, 1], indptr: [1] });
  });

  it('removes a fully covered merge and preserves untouched rows and cells', () => {
    const table = fixture();
    const result = edit(table, { index: 1, delta: -2 }, unchanged);
    expect(texts(result)).toEqual([['A', 'B', 'C', 'D'], ['M', 'N', 'O', 'P']]);
    expect(result.content[1]).toBe(table.content[3]);
    expect(result.attrs['rowHeights']).toMatchObject({ shape: [1, 2], data: [60], indptr: [1] });
  });
});

function move(table: RichDocNode, axis: 0 | 1, input: SheetMoveAxisInput) {
  const transaction = new DocTransaction();
  const grid = resolveDocTableGrid(table);
  moveDocTableGrid(transaction, table, [0], grid, axis,
    createAxisReorderPlan(input, axis === 0 ? grid.rows.length : grid.columns), nodes);
  const operations = transaction.steps.flatMap((step) => step.ops);
  expect(operations.some((operation) => RichDocOTActionName.NodeMove in operation)).toBe(true);
  const apply = (source: RichDocNode, ops: typeof operations) =>
    RichDocOT.applyCopyOnWrite({ type: 'doc', content: [source] }, ops, (schema) => nodes.createShallow(schema)).content![0] as RichDocNode;
  const result = apply(table, operations);
  expect(apply(result, RichDocOT.invert(operations))).toEqual(table);
  return result;
}

describe('Doc table axis moves', () => {
  it('moves a complete merged row block and its sparse heights', () => {
    const table = fixture();
    const result = move(table, 0, { index: 1, count: 2, before: 4 });
    expect(texts(result)).toEqual([['A', 'B', 'C', 'D'], ['M', 'N', 'O', 'P'], ['E', 'merge', 'H'], ['I', 'L']]);
    expect(result.content[2]).toBe(table.content[1]);
    expect(result.content[3]).toBe(table.content[2]);
    expect(result.attrs['rowHeights']).toMatchObject({ indptr: [1, 2], data: [60, 40] });
    expect(result.content[2].content[1].attrs).toEqual({ rowspan: 2, colspan: 2 });
  });

  it('moves a complete merged column block and sparse widths while retaining cells', () => {
    const table = fixture();
    const result = move(table, 1, { index: 1, count: 2, before: 0 });
    expect(texts(result)).toEqual([['B', 'C', 'A', 'D'], ['merge', 'E', 'H'], ['I', 'L'], ['N', 'O', 'M', 'P']]);
    expect(result.content[1].content[0]).toBe(table.content[1].content[1]);
    expect(result.attrs['columnWidths']).toMatchObject({ indptr: [0, 3], data: [40, 60] });
  });

  it('rejects a final permutation that would split a merge', () => {
    expect(() => move(fixture(), 0, { index: 1, before: 4 })).toThrow(SheetMergeStructureMoveError);
    expect(() => move(fixture(), 1, { index: 1, before: 4 })).toThrow(SheetMergeStructureMoveError);
  });

  it('retains the merged anchor when its logical top row changes within a contiguous span', () => {
    const result = move(fixture(), 0, { index: 1, before: 3 });
    expect(texts(result)).toEqual([['A', 'B', 'C', 'D'], ['I', 'merge', 'L'], ['E', 'H'], ['M', 'N', 'O', 'P']]);
    expect(result.content[1].content[1].attrs).toEqual({ rowspan: 2, colspan: 2 });
  });
});
