import * as commands from '../src';
import { DocNodeRegistry, type DocCursorPos } from '@searsuite/sear-domain-doc';
import { RichDocOT, type NodeSchema } from '@searsuite/sear-domain-ot';

function state(text: string, position: DocCursorPos): commands.DocCommandContext {
  const paragraphs = text.split('\n');
  return {
    pendingDoc: paragraphs.map((text) =>
      DocNodeRegistry.create({ type: 'paragraph', content: [{ type: 'text', text }] }),
    ),
    docSelection: { anchor: position, head: position },
    preferredX: null,
    lastSnapshot: {
      lines: paragraphs.map((text, index) => ({
        textNodePath: [index, 0],
        charStartOffset: 0,
        x: 0,
        y: index * 20,
        height: 20,
        fontAscent: 16,
        chars: [...text].map((char, textNodeOffset) => ({
          char,
          textNodeOffset,
          width: 10,
          height: 20,
          fontAscent: 16,
        })),
      })),
    },
  };
}
function apply(state: commands.DocCommandContext, transaction: commands.DocTransaction): NodeSchema {
  return RichDocOT.apply(
    JSON.parse(JSON.stringify({ type: 'doc', content: state.pendingDoc })),
    transaction.steps.flatMap((step) => step.ops),
  );
}
function plain(document: NodeSchema): string {
  return (
    document.content
      ?.map((block) => block.content?.map((node) => ('text' in node ? node.text : '')).join(''))
      .join('\n') ?? ''
  );
}

it('DOC-053 document-start navigation resets the preferred column and Down skips same-row fragments', () => {
  const context = state('AAA\nBBB\nCCC', { path: [2, 0], offset: 3 });
  context.pendingDoc[0].content.unshift(DocNodeRegistry.create({ type: 'text', text: '' }));
  const first = context.lastSnapshot!.lines[0];
  first.textNodePath = [0, 1];
  context.lastSnapshot!.lines.unshift({ ...first, textNodePath: [0, 0], chars: [] });
  for (const [direction, options] of [
    ['up', { granularity: commands.DocNavigationGranularity.Document }],
    ['down', {}],
  ] as const) {
    const movement = commands.moveCursorCommand(direction, false, options)(new commands.DocTransaction(), context);
    for (const step of movement.steps) context.docSelection = step.mapSelection(context.docSelection, context.pendingDoc);
    context.preferredX = movement.getMeta<number | null>('preferredX') ?? null;
  }
  const input = commands.inputCommand('X')(new commands.DocTransaction(), context);
  const result = apply(context, input);
  expect(plain(result)).toBe('AAA\nXBBB\nCCC');
  expect(RichDocOT.apply(result, RichDocOT.invert(input.steps.flatMap(step => step.ops))))
    .toEqual({ type: 'doc', content: context.pendingDoc });
});

it.each([
  ['DOC-004', 'SearSuite Doc 示例', [0, 0], 0, 'right', 'word', false, 'SearSuiteX Doc 示例'],
  ['DOC-005', 'SearSuite Doc 示例', [0, 0], 4, 'right', 'line', false, 'SearSuite Doc 示例X'],
  ['DOC-007', 'ABCDE', [0, 0], 5, 'left', 'line', true, 'X'],
  ['DOC-041', 'AAA\nBBB\nCCC', [2, 0], 3, 'up', 'document', false, 'XAAA\nBBB\nCCC'],
  ['DOC-046', 'AAA\nBBB\nCCC', [2, 0], 3, 'up', 'paragraph', false, 'AAA\nBBB\nXCCC'],
] as const)(
  '%s semantic movement affects the subsequent input at the expected boundary',
  (_id, text, path, offset, direction, granularity, shift, expected) => {
    const context = state(text, { path: [...path], offset });
    const transaction = commands.moveCursorCommand(direction, shift, { granularity })(
      new commands.DocTransaction(),
      context,
    );
    for (const step of transaction.steps)
      context.docSelection = step.mapSelection(context.docSelection, context.pendingDoc);
    const input = commands.inputCommand('X')(new commands.DocTransaction(), context);
    const operations = input.steps.flatMap((step) => step.ops);
    const next = apply(context, input);
    expect(plain(next)).toBe(expected);
    expect(RichDocOT.apply(next, RichDocOT.invert(operations))).toEqual({ type: 'doc', content: context.pendingDoc });
  },
);

it.each([
  ['DOC-006', 'alpha beta', 10, 'backward', 'word', 'alpha '],
  ['DOC-011', 'ABCDE', 3, 'forward', 'grapheme', 'ABCE'],
  ['DOC-037', 'alpha beta', 10, 'backward', 'line', ''],
] as const)(
  '%s semantic deletion removes the intended range with a complete inverse',
  (_id, text, offset, direction, granularity, expected) => {
    const context = state(text, { path: [0, 0], offset });
    const transaction = commands.deleteContentCommand({ direction, granularity })(
      new commands.DocTransaction(),
      context,
    );
    const operations = transaction.steps.flatMap((step) => step.ops);
    const next = apply(context, transaction);
    expect(plain(next)).toBe(expected);
    expect(RichDocOT.apply(next, RichDocOT.invert(operations))).toEqual({ type: 'doc', content: context.pendingDoc });
  },
);
