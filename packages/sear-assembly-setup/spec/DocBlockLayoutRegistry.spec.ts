import { DocBlockLayoutRegistry } from '../src/doc/DocBlockLayoutRegistry';
import { DocNodeRegistry, defaultRichTextParagraphLayoutDefaults, type RichTextChar } from '@searsuite/sear-domain-doc';

it('dispatches a paragraph to its registered inline child before shared text measurement', () => {
  const registry = new DocBlockLayoutRegistry();
  const calls: string[] = [];
  const char: RichTextChar = { char: 'X', width: 7, height: 10, fontAscent: 8, textNodeIndex: 0 };
  registry.register({
    nodeType: 'customInline',
    layout: (input) => {
      calls.push(input.node.type);
      return { lines: [], height: 0, chars: input.measureInline(input.node, input.path.at(-1)!) };
    },
  });
  const paragraph = DocNodeRegistry.create({ type: 'paragraph', content: [{ type: 'text', text: 'X' }] });
  paragraph.content[0].type = 'customInline';
  const result = registry.layout({
    node: paragraph,
    path: [3],
    width: 80,
    paragraphDefaults: defaultRichTextParagraphLayoutDefaults,
    measureInline: () => [char],
    measureParagraph: (_node, width, chars, path) => {
      calls.push(`measure:${width}:${path.join('.')}:${chars[0]?.char}`);
      return { lines: [], height: 10 };
    },
  });
  expect(calls).toEqual(['customInline', 'measure:80:3:X']);
  expect(result.height).toBe(10);
});

it('keeps compound block contributions local and releases only their own registration', () => {
  const first = new DocBlockLayoutRegistry(),
    second = new DocBlockLayoutRegistry();
  const dispose = first.register({ nodeType: 'table', layout: () => ({ lines: [], height: 32 }) });
  expect(first.has('table')).toBe(true);
  expect(second.has('table')).toBe(false);
  expect(() => first.register({ nodeType: 'table', layout: () => ({ lines: [], height: 1 }) })).toThrow('Duplicate');
  dispose();
  first.register({ nodeType: 'table', layout: () => ({ lines: [], height: 64 }) });
  dispose();
  expect(first.has('table')).toBe(true);
});

it('protects retained registration and disposal handles after visual assembly is sealed', () => {
  const registry = new DocBlockLayoutRegistry();
  const dispose = registry.register({ nodeType: 'table', layout: () => ({ lines: [], height: 32 }) });
  let authorized = false;
  registry.enforceWriteBoundary(() => {
    if (!authorized) throw new Error('outside command');
  });
  expect(() => registry.register({ nodeType: 'other', layout: () => ({ lines: [], height: 1 }) })).toThrow(
    'outside command',
  );
  expect(dispose).toThrow('outside command');
  authorized = true;
  dispose();
  expect(registry.has('table')).toBe(false);
});

it('dispatches a custom block renderer through the same editor-local node registration', () => {
  const registry = new DocBlockLayoutRegistry();
  const source = DocNodeRegistry.create({ type: 'paragraph', content: [] });
  source.type = 'customBlock';
  const block = { index: 0 } as Parameters<DocBlockLayoutRegistry['createBlock']>[1];
  const rect = { x: 0, y: 0, width: 30, height: 10 };
  const node = {} as NonNullable<ReturnType<DocBlockLayoutRegistry['createBlock']>>;
  const createBlock = jest.fn(() => node);
  const dispose = registry.register({ nodeType: 'customBlock', layout: () => ({ lines: [], height: 10 }), createBlock });
  expect(registry.hasBlockRenderers()).toBe(true);
  expect(registry.createBlock(source, block, rect)).toBe(node);
  expect(createBlock).toHaveBeenCalledWith(source, block, rect);
  dispose();
  expect(registry.hasBlockRenderers()).toBe(false);
  expect(registry.createBlock(source, block, rect)).toBeUndefined();
});
