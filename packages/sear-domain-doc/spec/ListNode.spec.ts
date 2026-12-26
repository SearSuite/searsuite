import { DocListKind, DocNodeRegistry, ListItemNode, ListNode } from '../src';

it('round-trips nested numbering without writing ordinals to individual items', () => {
  const paragraph = { type: 'paragraph', content: [{ type: 'text', text: 'Task' }] };
  const nested = { type: ListNode.nodeType, attrs: { kind: DocListKind.Bullet },
    content: [{ type: ListItemNode.nodeType, content: [paragraph] }] };
  const schema = { type: ListNode.nodeType, attrs: { kind: DocListKind.Ordered, start: 12 },
    content: [{ type: ListItemNode.nodeType, content: [paragraph, nested] }] };
  const node = DocNodeRegistry.create(schema);
  expect(node).toBeInstanceOf(ListNode);
  expect(node.content[0]).toBeInstanceOf(ListItemNode);
  expect(node.content[0].attrs).toEqual({});
  expect(DocNodeRegistry.create(JSON.parse(JSON.stringify(node)))).toEqual(node);
});

it.each([
  { kind: 'unknown' }, { kind: DocListKind.Bullet, start: 1 },
  { kind: DocListKind.Ordered, start: 0 }, { kind: DocListKind.Ordered, start: 1.5 },
])('rejects invalid list attributes %p', (attrs) => {
  expect(() => DocNodeRegistry.create({ type: ListNode.nodeType, attrs })).toThrow();
});
