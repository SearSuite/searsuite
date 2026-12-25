import { CellType } from '@searsuite/sear-domain-cell-types';
import { planDocTableSelectionPaste } from '../src/blockPlugin/table/planDocTableSelectionPaste';
import { DocTableRangeFragment, planDocTableRangeFormats } from '../src/blockPlugin/table/DocTableRangeClipboard';
import { projectDocTableCellFormats } from '../src/blockPlugin/table/DocTableStructure';
import { SheetBorderLineStyle, SheetBorderPreset } from '@searsuite/sear-plugin-cell-border';
import { planDocTableCellFormat, diffDocTableCellFormat } from '../src/blockPlugin/table/DocTableCellFormats';
import { resolveDocTableActionTarget } from '../src/blockPlugin/table/DocTableActions';
import { DocTransaction, createDocSelectionOTStep, mapDocSelectionSteps } from '@searsuite/sear-domain-commands';
import {
  createDocTextSelectionState,
  DocNodeRegistry,
  DocSelectionRegistry,
  DocSelectionPointType,
  DocSelectionType,
  DocTableCellAttribute,
  DocTableCellFormatAttribute,
  DocTableSelectionMode,
  DocSelectionUpdateMode,
  docTextPoint,
  registerTableDocNodes,
  type RichDocNode,
  type DocTextSelection,
  type DocBlockSelection,
} from '@searsuite/sear-domain-doc';
import { RichDocOT, RichDocOTActionName, type RichDocOTOperation } from '@searsuite/sear-domain-ot';
import { docTableSelectionContainer, docTableSelectionDefinition } from '../src/blockPlugin/table/DocTableSelection';
import { planDocTableTab } from '../src/blockPlugin/table/DocTableTabNavigation';

describe('table selection transaction mapping', () => {
  const nodes = new DocNodeRegistry();
  registerTableDocNodes(nodes);
  const registry = new DocSelectionRegistry();
  registry.register(docTableSelectionDefinition);
  registry.registerContainer(docTableSelectionContainer);
  const paragraph = (text: string) => nodes.create({ type: 'paragraph', content: [{ type: 'text', text }] });
  const cell = (text: string, span = 1) =>
    nodes.create({
      type: 'tableCell',
      attrs: { [DocTableCellAttribute.ColumnSpan]: span },
      content: [paragraph(text)],
    });
  function fixture() {
    return [
      paragraph('before'),
      nodes.create({ type: 'table', content: [{ type: 'tableRow', content: [cell('merged', 2), cell('target')] }] }),
      paragraph('after'),
    ];
  }
  const target = { type: DocSelectionPointType.Cell as const, tablePath: [1], row: 0, column: 2 };
  const item = {
    id: 'table',
    groupId: 'group',
    type: DocSelectionType.Table as const,
    tablePath: [1],
    mode: DocTableSelectionMode.Cells,
    anchor: target,
    head: target,
  };
  it('plans vertical coverage at the physical child index and rejects partial or conflicting spans', () => {
    const document = [paragraph('before'), nodes.create({
      type: 'table',
      content: [0, 1].map(() => ({ type: 'tableRow', content: [cell('merged', 2), cell('target')] })),
    })];
    const context = { document, nodes };
    const value = { type: CellType.RichText, value: [paragraph('source')] };
    const fragment = new DocTableRangeFragment({
      rows: [[value], [null]], merges: [{ start: [0, 0], end: [1, 0] }],
    });
    expect(planDocTableSelectionPaste(item, fragment, context)).toEqual(expect.arrayContaining([
      { path: [1, 0, 1], attribute: DocTableCellAttribute.RowSpan, value: 2 },
      { path: [1, 1, 1], remove: true },
    ]));
    const last = { ...target, row: 1 };
    expect(planDocTableSelectionPaste({ ...item, anchor: last, head: last }, fragment, context)).toBeUndefined();
    const invalid = new DocTableRangeFragment({ ...fragment.range, rows: [[value], [value]] });
    expect(planDocTableSelectionPaste(item, invalid, context)).toBeUndefined();
    const conflict = { ...target, column: 0 };
    expect(planDocTableSelectionPaste({ ...item, anchor: conflict, head: conflict }, fragment, context)).toBeUndefined();
  });

  const apply = (document: RichDocNode[], transaction: DocTransaction) =>
    RichDocOT.applyCopyOnWrite(
      { type: 'doc', content: document },
      transaction.steps.flatMap((step) => step.ops),
      (schema) => nodes.createShallow(schema),
    ).content as RichDocNode[];

  it('moves the native caret past merged slots without changing an out-of-table selection', () => {
    const document = fixture();
    const plan = (state: ReturnType<typeof createDocTextSelectionState>, backward = false) =>
      planDocTableTab(document, nodes, registry, state, backward);
    const first = { path: [1, 0, 0, 0, 0], offset: 0 };
    const last = { path: [1, 0, 1, 0, 0], offset: 0 };
    const start = createDocTextSelectionState({ anchor: first, head: { ...first, offset: 3 } });
    const next = plan(start)!;
    expect(next.selection).toEqual(createDocTextSelectionState({ anchor: last, head: last }));
    expect(next.cell).toEqual(target);
    expect(plan(next.selection)?.selection).toBe(next.selection);
    expect(plan(next.selection, true)?.selection).toEqual(createDocTextSelectionState({ anchor: first, head: first }));

    const paragraph = { path: [0, 0], offset: 0 };
    expect(plan(createDocTextSelectionState({ anchor: paragraph, head: paragraph }))).toBeUndefined();
    expect(plan(createDocTextSelectionState({ anchor: first, head: last }))).toBeUndefined();
  });

  it('cycles the active cell inside a native range without changing its bounds', () => {
    const document = fixture();
    const anchor = { row: 0, column: 0 };
    const range = { ...item, anchor };
    const state = registry.withPrimary([range]);
    const forward = planDocTableTab(document, nodes, registry, state, false)!;
    expect(forward.selection.selections[0]).toMatchObject({ anchor, head: target, activeCell: anchor });
    const backward = planDocTableTab(document, nodes, registry, forward.selection, true)!;
    expect(backward.selection.selections[0]).toMatchObject({
      anchor, head: target, activeCell: { row: 0, column: 2 },
    });
  });

  it('plans sparse fill and outline formats over logical merged slots', () => {
    const selected = { ...item, anchor: { row: 0, column: 0 }, head: { row: 0, column: 0 } };
    const table = resolveDocTableActionTarget(fixture(), registry.withPrimary([selected]))!;
    const fill = planDocTableCellFormat(table, { attribute: DocTableCellFormatAttribute.Fill, fill: '#ffdd00' })!;
    expect(fill.data).toEqual({ data: ['#ffdd00', '#ffdd00'], indices: [0, 2], indptr: [0, 1] });
    expect(planDocTableCellFormat(table, { attribute: DocTableCellFormatAttribute.Fill, fill: null })).toBeUndefined();
    expect(projectDocTableCellFormats({ [DocTableCellFormatAttribute.Fill]: fill.data! }, [1, 3], [2, 3],
      (row) => row + 1, (column) => column)).toMatchObject([
      { next: { data: ['#ffdd00', '#ffdd00'], indices: [0, 0, 2], indptr: [0, 1] } },
    ]);
    expect(diffDocTableCellFormat(fill.data, undefined, [1, 3])).toMatchObject([
      { p: [0, 0], uc: { value: null, prev: '#ffdd00' } },
      { p: [0, 1], uc: { value: null, prev: '#ffdd00' } },
    ]);
    const stroke = { color: '#aa2244', style: SheetBorderLineStyle.Dashed };
    const border = planDocTableCellFormat(table, { attribute: DocTableCellFormatAttribute.Border, preset: SheetBorderPreset.Outside, stroke })!;
    expect(border.data?.data).toEqual([
      { top: stroke, bottom: stroke, left: stroke },
      { top: stroke, bottom: stroke, right: stroke },
    ]);
  });

  it('projects a filtered Sheet copy against the destination and clears only supplied sparse channels', () => {
    const attrs = { cellFills: { data: ['#abcdef'], indices: [0, 0, 1, 1], indptr: [1] } };
    const before = JSON.stringify(attrs);
    const source = { rows: [[null], [null]], ownerFormatsByRow: [[], [
      { id: 'sheet.cellFill', portable: { width: 1, height: 1, values: [] } },
      { id: 'sheet.verticalAlignment', portable: { width: 1, height: 1, values: [[0, 'bottom']] } },
    ]] };
    const updates = planDocTableRangeFormats(source, [1], attrs, [3, 3], [0, 1], [1, 2]);
    expect(updates).toContainEqual({ path: [1], attribute: DocTableCellFormatAttribute.Fill, value: undefined });
    expect(updates).toContainEqual({ path: [1], attribute: DocTableCellFormatAttribute.VerticalAlignment,
      value: { data: ['bottom'], indices: [0, 0, 1, 1], indptr: [1] } });
    expect(JSON.stringify(attrs)).toBe(before);
    expect(planDocTableRangeFormats({ rows: [[null]] }, [1], attrs, [3, 3], [0, 0], [0, 0])).toEqual([]);
  });

  it('follows the source cell after inserting a root and a cell beside a merged anchor', () => {
    const before = fixture();
    const state = registry.withPrimary([item]);
    const transaction = new DocTransaction()
      .insertNode([0], paragraph('inserted root'))
      .insertNode([2, 0, 1], cell('inserted cell'));
    const after = apply(before, transaction);
    const mapped = registry.normalize(mapDocSelectionSteps(registry, state, transaction.steps, after, before, nodes), {
      document: after,
      nodes,
    });
    expect(mapped.selections).toMatchObject([
      { tablePath: [2], anchor: { row: 0, column: 3 }, head: { row: 0, column: 3 } },
    ]);
    expect(registry.capture(mapped, { document: after, nodes }).plainText).toBe('target');
  });

  it('maps the active cell inside a selected range and clears an invalid active cell', () => {
    const before = fixture();
    const range = { ...item, anchor: { row: 0, column: 0 }, activeCell: { row: 0, column: 2 } };
    const state = registry.withPrimary([range]);
    const transaction = new DocTransaction().insertNode([1, 0, 1], cell('inserted cell'));
    const after = apply(before, transaction);
    const mapped = registry.normalize(mapDocSelectionSteps(registry, state, transaction.steps, after, before, nodes), {
      document: after,
      nodes,
    });
    expect(mapped.selections[0]).toMatchObject({
      anchor: { row: 0, column: 0 }, head: { row: 0, column: 3 }, activeCell: { row: 0, column: 3 },
    });
    const invalid = { ...range, activeCell: { row: 0, column: 4 } };
    expect(registry.normalize(registry.withPrimary([invalid]), { document: before, nodes }).selections[0])
      .not.toHaveProperty('activeCell');
  });

  it('applies the same mapping to raw operations and excludes a redundant text fragment in a selected cell', () => {
    const before = fixture();
    const state = registry.withPrimary([item]);
    const point = { path: [1, 0, 1, 0, 0], offset: 1 };
    const selected = registry.selectGroup(
      state,
      [
        {
          id: '',
          groupId: '',
          type: DocSelectionType.Text,
          anchor: point,
          head: { ...point, offset: 3 },
        } as DocTextSelection,
      ],
      docTextPoint(point),
      docTextPoint({ ...point, offset: 3 }),
      DocSelectionUpdateMode.Add,
      { document: before, nodes },
    );
    expect(selected.selections).toHaveLength(1);
    const transaction = new DocTransaction().insertNode([1, 0, 1], cell('another'));
    const after = apply(before, transaction);
    const mapped = mapDocSelectionSteps(
      registry,
      selected,
      [createDocSelectionOTStep(transaction.steps.flatMap((step) => step.ops))],
      after,
      before,
      nodes,
    );
    expect(mapped.selections).toMatchObject([{ anchor: { row: 0, column: 3 } }]);
    expect(registry.capture(mapped, { document: after, nodes }).plainText).toBe('target');
  });

  it('keeps both source blocks when a structural move splits an interval', () => {
    const before = ['a', 'b', 'c', 'd'].map(paragraph);
    const state = registry.withPrimary([
      {
        id: 'blocks',
        groupId: 'group',
        type: DocSelectionType.Block,
        parentPath: [],
        from: 0,
        to: 2,
      } as DocBlockSelection,
    ]);
    const ops: RichDocOTOperation[] = [{ p: [0], [RichDocOTActionName.NodeMove]: [3] }];
    const after = RichDocOT.applyCopyOnWrite({ type: 'doc', content: before }, ops, (schema) =>
      nodes.createShallow(schema),
    ).content as RichDocNode[];
    const mapped = registry.normalize(
      mapDocSelectionSteps(registry, state, [createDocSelectionOTStep(ops)], after, before, nodes),
      { document: after, nodes },
    );
    expect(mapped.selections).toMatchObject([
      { from: 0, to: 1 },
      { from: 3, to: 4 },
    ]);
    expect(new Set(mapped.selections.map((selection) => selection.id)).size).toBe(2);
    expect(registry.capture(mapped, { document: after, nodes }).plainText).toBe('b\na');
  });

  it('captures native cell text and a disjoint grid range in logical document order', () => {
    const document = fixture();
    const point = { path: [1, 0, 0, 0, 0], offset: 0 };
    const head = { ...point, offset: 3 };
    const state = registry.selectGroup(
      registry.withPrimary([item]),
      [{ id: '', groupId: '', type: DocSelectionType.Text, anchor: point, head } as DocTextSelection],
      docTextPoint(point),
      docTextPoint(head),
      DocSelectionUpdateMode.Add,
      { document, nodes },
    );
    expect(registry.capture(state, { document, nodes }).plainText).toBe('mer\ntarget');
  });
});
