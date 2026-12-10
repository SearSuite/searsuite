import {
  DocNodeRegistry,
  ParagraphNode,
  TextNode,
  type DocCursorPos,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { RichDocOT, type NodeSchema, type RichDocOTOperation } from '@searsuite/sear-domain-ot';
import { deleteBackwardCommand, splitParagraphCommand, DocTransaction, type DocCommandContext } from '../src';

function styledDocument(): RichDocNode[] {
  return [
    DocNodeRegistry.create({
      id: 'paragraph',
      type: 'paragraph',
      attrs: {},
      content: [
        { id: 'a', type: 'text', text: 'A', attrs: {}, content: [] },
        { id: 'bc', type: 'text', text: 'BC', attrs: { textStyle: { bold: true } }, content: [] },
        { id: 'de', type: 'text', text: 'DE', attrs: {}, content: [] },
      ],
    }),
  ];
}

function applyDocument(document: RichDocNode[], operations: RichDocOTOperation[]): NodeSchema {
  // RichDocOT edits its working tree; the original fixture must survive inverse assertions.
  const working = JSON.parse(JSON.stringify({ type: 'doc', content: document })) as NodeSchema;
  return RichDocOT.apply(working, operations);
}

describe('rich document editing boundaries', () => {
  it('splits a nested registered text block atomically with fresh IDs and complete inverse', () => {
    const nodes = new DocNodeRegistry();
    for (const [type, role] of [
      ['custom-block', 'block'],
      ['custom-text', 'text'],
    ] as const) {
      nodes.register({
        type,
        role,
        create: (schema) => {
          const node = role === 'text' ? new TextNode(schema) : new ParagraphNode(schema);
          node.type = type;
          return node;
        },
      });
    }
    const document = nodes.create({
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [
            {
              type: 'tableCell',
              content: [
                {
                  id: 'custom-block',
                  type: 'custom-block',
                  attrs: { lineSpacing: 2 },
                  content: [
                    { id: 'a', type: 'custom-text', text: 'AB', attrs: { color: 'red' } },
                    { id: 'b', type: 'custom-text', text: 'CD', attrs: { color: 'blue' } },
                    { id: 'c', type: 'custom-text', text: 'EF' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const source = [document];
    const before = JSON.parse(JSON.stringify(source));
    let id = 0;
    const state: DocCommandContext = {
      pendingDoc: source,
      nodes,
      createNodeId: () => `fresh-${++id}`,
      docSelection: { anchor: { path: [0, 0, 0, 0, 0], offset: 1 }, head: { path: [0, 0, 0, 0, 1], offset: 1 } },
      preferredX: null,
      lastSnapshot: null,
    };
    const transaction = splitParagraphCommand()(new DocTransaction(), state);
    expect(source).toEqual(before);
    const operations = transaction.steps.flatMap((step) => step.ops);
    const next = applyDocument(source, operations);
    const blocks = next.content?.[0]?.content?.[0]?.content?.[0]?.content;
    expect(blocks?.map((block) => block.content?.map((node) => ('text' in node ? node.text : '')).join(''))).toEqual([
      'A',
      'DEF',
    ]);
    expect(blocks?.[1]).toMatchObject({ id: 'fresh-2', type: 'custom-block', attrs: { lineSpacing: 2 } });
    expect(blocks?.[1].content?.[1]).toMatchObject({ id: 'b', text: 'D', attrs: { color: 'blue' } });
    expect(blocks?.[1].content?.[2]).toMatchObject({ id: 'c', text: 'EF' });
    expect(RichDocOT.apply(next, RichDocOT.invert(operations))).toEqual({ type: 'doc', content: before });
  });

  it('backspace at a table cell start never joins across cells', () => {
    const document = [
      DocNodeRegistry.create({
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: ['A', 'B'].map((text) => ({
              type: 'tableCell',
              content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
            })),
          },
        ],
      }),
    ];
    const position = { path: [0, 0, 1, 0, 0], offset: 0 };
    const transaction = deleteBackwardCommand()(new DocTransaction(), {
      pendingDoc: document,
      docSelection: { anchor: position, head: position },
      preferredX: null,
      lastSnapshot: null,
    });
    expect(transaction.steps.flatMap((step) => step.ops)).toEqual([]);
  });

  it.each([false, true])('DOC-035 Enter replaces the complete rich selection (cross-block: %s)', (crossBlock) => {
    const document = styledDocument();
    if (crossBlock)
      document.push(
        DocNodeRegistry.create({ id: 'last', type: 'paragraph', content: [{ type: 'text', text: 'XYZ' }] }),
      );
    const lastIndex = document.length - 1;
    const lastChildIndex = document[lastIndex].content.length - 1;
    const lastText = Reflect.get(document[lastIndex].content[lastChildIndex], 'text') as string;
    const state: DocCommandContext = {
      pendingDoc: document,
      docSelection: {
        anchor: { path: [0, 0], offset: 0 },
        head: { path: [lastIndex, lastChildIndex], offset: lastText.length },
      },
      preferredX: null,
      lastSnapshot: null,
    };
    const transaction = splitParagraphCommand()(new DocTransaction(), state);
    const operations = transaction.steps.flatMap((step) => step.ops);
    const next = applyDocument(document, operations);
    expect(
      next.content?.map((block) => block.content?.map((node) => ('text' in node ? node.text : '')).join('')),
    ).toEqual(['', '']);
    expect(RichDocOT.apply(next, RichDocOT.invert(operations))).toEqual({ type: 'doc', content: document });
  });

  it('DOC-017 splitting preserves the trailing text style and preserves all data on undo', () => {
    const document = [
      DocNodeRegistry.create({
        id: 'block',
        type: 'paragraph',
        content: [{ id: 'text', type: 'text', text: 'ABCD', attrs: { textStyle: { fontSize: 36, color: 'red' } } }],
      }),
    ];
    const position = { path: [0, 0], offset: 2 };
    const state: DocCommandContext = {
      pendingDoc: document,
      docSelection: { anchor: position, head: position },
      preferredX: null,
      lastSnapshot: null,
    };
    const transaction = splitParagraphCommand()(new DocTransaction(), state);
    const operations = transaction.steps.flatMap((step) => step.ops);
    const next = applyDocument(document, operations);
    expect(next.content?.[1]?.content?.[0]).toMatchObject({ text: 'CD', attrs: document[0].content[0].attrs });
    expect(next.content?.[1]?.content?.[0]?.id).not.toBe('text');
    expect(RichDocOT.apply(next, RichDocOT.invert(operations))).toEqual({ type: 'doc', content: document });
  });

  it('DOC-043 new paragraphs inherit line spacing and space after', () => {
    const document = styledDocument();
    document[0].attrs = { lineSpacing: 2, paragraphSpacingAfter: 24 };
    const position = { path: [0, 2], offset: 2 };
    const state: DocCommandContext = {
      pendingDoc: document,
      docSelection: { anchor: position, head: position },
      preferredX: null,
      lastSnapshot: null,
    };
    const transaction = splitParagraphCommand()(new DocTransaction(), state);
    const next = applyDocument(
      document,
      transaction.steps.flatMap((step) => step.ops),
    );
    expect(next.content?.[1]?.attrs).toEqual(document[0].attrs);
  });

  it('DOC-033 joins all styled leaves at the true block start without changing their identities', () => {
    const previous = DocNodeRegistry.create({
      id: 'previous',
      type: 'paragraph',
      content: [{ id: 'prev-text', type: 'text', text: 'PREV' }],
    });
    const document = [previous, ...styledDocument()];
    const position = { path: [1, 0], offset: 0 };
    const state: DocCommandContext = {
      pendingDoc: document,
      docSelection: { anchor: position, head: position },
      preferredX: null,
      lastSnapshot: null,
    };
    const transaction = deleteBackwardCommand()(new DocTransaction(), state);
    const next = applyDocument(
      document,
      transaction.steps.flatMap((step) => step.ops),
    );
    expect(next.content).toHaveLength(1);
    expect(next.content?.[0]?.content?.map((node) => ('text' in node ? node.text : '')).join('')).toBe('PREVABCDE');
    expect(next.content?.[0]?.content?.slice(-3)).toEqual(document[1].content);
  });

  it('DOC-034 undoing a paragraph join restores every styled leaf and block attribute', () => {
    const previous = DocNodeRegistry.create({ type: 'paragraph', content: [{ type: 'text', text: 'PREV' }] });
    const document = [previous, ...styledDocument()];
    document[1].attrs = { lineSpacing: 2, paragraphSpacingAfter: 24 };
    const position = { path: [1, 0], offset: 0 };
    const state: DocCommandContext = {
      pendingDoc: document,
      docSelection: { anchor: position, head: position },
      preferredX: null,
      lastSnapshot: null,
    };
    const transaction = deleteBackwardCommand()(new DocTransaction(), state);
    const operations = transaction.steps.flatMap((step) => step.ops);
    const root = { type: 'doc', content: document } as NodeSchema;
    const joined = applyDocument(document, operations);
    expect(RichDocOT.apply(joined, RichDocOT.invert(operations))).toEqual(root);
  });

  it('DOC-026 preserves the appended text color independently from the preceding run', () => {
    const document = [
      DocNodeRegistry.create({
        type: 'paragraph',
        content: [{ type: 'text', text: 'AAA', attrs: { textStyle: { color: 'green' } } }],
      }),
      DocNodeRegistry.create({
        type: 'paragraph',
        content: [{ id: 'black', type: 'text', text: 'BBB', attrs: { textStyle: { color: 'black' } } }],
      }),
    ];
    const position = { path: [1, 0], offset: 0 };
    const state: DocCommandContext = {
      pendingDoc: document,
      docSelection: { anchor: position, head: position },
      preferredX: null,
      lastSnapshot: null,
    };
    const transaction = deleteBackwardCommand()(new DocTransaction(), state);
    const joined = applyDocument(
      document,
      transaction.steps.flatMap((step) => step.ops),
    );
    expect(joined.content?.[0]?.content?.find((node) => node.id === 'black')).toEqual(document[1].content[0]);
  });

  it('DOC-032 preserves the surrounding paragraph when deleting at an internal styled boundary', () => {
    const previous = DocNodeRegistry.create({
      id: 'previous',
      type: 'paragraph',
      content: [{ type: 'text', text: 'PREV' }],
    });
    const document = [previous, ...styledDocument()];
    const position: DocCursorPos = { path: [1, 1], offset: 0 };
    const state: DocCommandContext = {
      pendingDoc: document,
      docSelection: { anchor: position, head: position },
      preferredX: null,
      lastSnapshot: null,
    };
    const transaction = deleteBackwardCommand()(new DocTransaction(), state);
    const operations = transaction.steps.flatMap((step) => step.ops);
    const root = { type: 'doc', content: document } as NodeSchema;
    const next = applyDocument(document, operations);
    expect(
      next.content?.map((block) => block.content?.map((node) => ('text' in node ? node.text : '')).join('')),
    ).toEqual(['PREV', 'BCDE']);
    expect(RichDocOT.apply(next, RichDocOT.invert(operations))).toEqual(root);
  });

  it('DOC-031 deletes the grapheme before a styled run and restores all node data on undo', () => {
    const document = styledDocument();
    const position: DocCursorPos = { path: [0, 1], offset: 0 };
    const state: DocCommandContext = {
      pendingDoc: document,
      docSelection: { anchor: position, head: position },
      preferredX: null,
      lastSnapshot: null,
    };
    const transaction = deleteBackwardCommand()(new DocTransaction(), state);
    const operations = transaction.steps.flatMap((step) => step.ops);
    const root = { type: 'doc', content: document } as NodeSchema;
    const next = applyDocument(document, operations);
    expect(
      next.content?.flatMap((block) => block.content?.map((node) => ('text' in node ? node.text : ''))).join(''),
    ).toBe('BCDE');
    expect(next.content?.[0]?.content?.find((node) => node.id === 'bc')?.attrs).toEqual({ textStyle: { bold: true } });
    expect(RichDocOT.apply(next, RichDocOT.invert(operations))).toEqual(root);
  });
});
