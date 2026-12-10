import { DocNodeRegistry } from '@searsuite/sear-domain-doc';
import { RichDocOT } from '@searsuite/sear-domain-ot';
import { DocTransaction, inputCommand, selectTextUnitCommand, type DocCommandContext } from '../src';

it.each(['word', 'paragraph'] as const)(
  'selects an entire %s across styled runs and retains reversible edits',
  (granularity) => {
    const document = [
      DocNodeRegistry.create({
        type: 'paragraph',
        content: [
          { id: 'first', type: 'text', text: 'Sear', attrs: { textStyle: { bold: true } } },
          { id: 'second', type: 'text', text: 'Suite Doc' },
        ],
      }),
    ];
    const position = { path: [0, 1], offset: 2 };
    const state: DocCommandContext = {
      pendingDoc: document,
      docSelection: { anchor: position, head: position },
      preferredX: null,
      lastSnapshot: null,
    };
    const selection = selectTextUnitCommand(position, granularity)(new DocTransaction(), state);
    for (const step of selection.steps) state.docSelection = step.mapSelection(state.docSelection, document);
    const transaction = inputCommand('X')(new DocTransaction(), state);
    const operations = transaction.steps.flatMap((step) => step.ops);
    const before = { type: 'doc', content: document };
    const next = RichDocOT.apply(JSON.parse(JSON.stringify(before)), operations);
    expect(next.content?.[0].content?.map((node) => ('text' in node ? node.text : '')).join('')).toBe(
      granularity === 'word' ? 'X Doc' : 'X',
    );
    expect(RichDocOT.apply(next, RichDocOT.invert(operations))).toEqual(before);
  },
);
