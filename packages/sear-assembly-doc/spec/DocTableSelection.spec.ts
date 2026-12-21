import { DocTransaction, createDocSelectionOTStep, mapDocSelectionSteps } from '@searsuite/sear-domain-commands';
import {
  DocNodeRegistry,
  DocSelectionRegistry,
  DocSelectionPointType,
  DocSelectionType,
  DocTableCellAttribute,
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
  const apply = (document: RichDocNode[], transaction: DocTransaction) =>
    RichDocOT.applyCopyOnWrite(
      { type: 'doc', content: document },
      transaction.steps.flatMap((step) => step.ops),
      (schema) => nodes.createShallow(schema),
    ).content as RichDocNode[];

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
