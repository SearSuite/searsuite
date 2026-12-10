import { DocNodeRegistry, ParagraphNode, TextNode, readSelectedDocTextBlocks } from '../src';

it('excludes an end block at offset zero after empty styled runs', () => {
  const document = [
    DocNodeRegistry.create({ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }),
    DocNodeRegistry.create({
      type: 'paragraph',
      content: [
        { type: 'text', text: '' },
        { type: 'text', text: 'B' },
      ],
    }),
  ];
  expect(
    readSelectedDocTextBlocks(document, { anchor: { path: [0, 0], offset: 0 }, head: { path: [1, 1], offset: 0 } }).map(
      (block) => block.path,
    ),
  ).toEqual([[0]]);
  expect(
    readSelectedDocTextBlocks(document, { anchor: { path: [1, 1], offset: 0 }, head: { path: [1, 1], offset: 0 } }).map(
      (block) => block.path,
    ),
  ).toEqual([[1]]);
});

it('reads registered nested text blocks without formatting table containers', () => {
  const nodes = new DocNodeRegistry();
  nodes.register({
    type: 'custom-block',
    role: 'block',
    create: (schema) => {
      const node = new ParagraphNode(schema);
      node.type = schema.type;
      return node;
    },
  });
  nodes.register({
    type: 'custom-text',
    role: 'text',
    create: (schema) => {
      const node = new TextNode(schema);
      node.type = schema.type;
      return node;
    },
  });
  const document = [
    nodes.create({
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [
            {
              type: 'tableCell',
              content: [
                { type: 'custom-block', content: [{ type: 'custom-text', text: 'A' }] },
                { type: 'custom-block', content: [{ type: 'custom-text', text: 'B' }] },
              ],
            },
          ],
        },
      ],
    }),
  ];
  const selection = { anchor: { path: [0, 0, 0, 0, 0], offset: 0 }, head: { path: [0, 0, 0, 1, 0], offset: 0 } };
  expect(readSelectedDocTextBlocks(document, selection, nodes).map((block) => block.path)).toEqual([[0, 0, 0, 0]]);
});

it('a collapsed selection only traverses its document branch', () => {
  const unselected = DocNodeRegistry.create({ type: 'paragraph', content: [{ type: 'text', text: 'untouched' }] });
  const text = DocNodeRegistry.create({ type: 'paragraph', content: [{ type: 'text', text: 'selected' }] });
  const position = { path: [1000, 0], offset: 1 };
  const document = Array.from({ length: 1001 }, (_, index) => (index === 1000 ? text : unselected));
  const content = jest.spyOn(unselected.content, 'some');
  expect(readSelectedDocTextBlocks(document, { anchor: position, head: position }).map((block) => block.path)).toEqual([
    [1000],
  ]);
  expect(content).not.toHaveBeenCalled();
});
