import { createDocTextSelectionState } from '@searsuite/sear-domain-doc';
import { type RichDocNode } from '@searsuite/sear-domain-doc';
import { RichDocOT, type NodeSchema, type RichDocOTOperation } from '@searsuite/sear-domain-ot';
import { captureDocument, createDocumentDraft, documentsEqual, exportDocument } from '../src/input/DocDocumentVersion';
import { adoptCommittedDocEditingState } from '../src/input/lockCommittedDocEditingState';

const paragraph = (id: string) => ({
  type: 'paragraph',
  id,
  attrs: {},
  content: [{ type: 'text', text: id, content: [] }],
});
function commit(nodes: NodeSchema[]) {
  return adoptCommittedDocEditingState({
    pendingDoc: nodes as RichDocNode[],
    docSelection: createDocTextSelectionState({ anchor: { path: [0, 0], offset: 0 }, head: { path: [0, 0], offset: 0 } }),
    preferredX: null,
  }).pendingDoc;
}
function stage(nodes: RichDocNode[], operations: RichDocOTOperation[]) {
  return RichDocOT.applyCopyOnWrite(
    { type: 'doc', content: nodes },
    operations,
    (schema) => schema,
    createDocumentDraft(nodes, operations.length),
  ).content!;
}

it('keeps edited ranks aligned through insertion, movement and deletion across leaves', () => {
  const original = commit(Array.from({ length: 100 }, (_, i) => paragraph(String(i))));
  const before = captureDocument(original);
  const ops: RichDocOTOperation[] = [
    { p: [35, 0, 0], si: 'a' },
    { p: [0], ni: paragraph('x') },
    { p: [0, 0, 0], si: 'b' },
    { p: [36], nm: [3] },
    { p: [1], nd: original[0] },
    { p: [60], nd: original[60], ni: paragraph('y') },
  ];
  const expected = RichDocOT.apply({ type: 'doc', content: exportDocument(before) }, ops);
  const after = commit(stage(original, ops));
  expect(after).toEqual(expected.content);
  expect(after[99]).toBe(original[99]);
  expect(Object.isFrozen(after[2].content[0])).toBe(true);
  expect(documentsEqual(before, captureDocument(after))).toBe(false);
  const exported = exportDocument(before);
  exported[0].type = 'mutated';
  expect(exportDocument(before)).toEqual(original);
  expect(
    documentsEqual(
      before,
      captureDocument(
        commit(
          stage(original, [
            { p: [35, 0, 0], si: 'a' },
            { p: [35, 0, 0], sd: 'a' },
          ]),
        ),
      ),
    ),
  ).toBe(true);
});

it('rejects invalid changes without publishing the candidate or mutating a retained root', () => {
  const original = commit([paragraph('a'), paragraph('b')]);
  const before = captureDocument(original);
  expect(() =>
    stage(original, [
      { p: [0], ni: paragraph('c') },
      { p: [1, 0, 0], sd: 'wrong' },
    ]),
  ).toThrow('StringDelete mismatch');
  const candidate = stage(original, [{ p: [0], ni: paragraph('c') }]);
  Object.defineProperty(candidate[0], 'unsafe', { get: () => 1 });
  expect(() => commit(candidate)).toThrow('accessors');
  expect(captureDocument(original)).toBe(before);
  expect(exportDocument(before)).toEqual([paragraph('a'), paragraph('b')]);
  expect(createDocumentDraft(original, 200)).toBeUndefined();
});
