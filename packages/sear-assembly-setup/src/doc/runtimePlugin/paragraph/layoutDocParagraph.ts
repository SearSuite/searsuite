import { type DocBlockContentLayout, type DocBlockLayoutInput } from '../../DocBlockLayoutRegistry';

/** Text leaves supply shaped runs; the shared paragraph measurer wraps their combined stream. */
export function layoutDocParagraph(input: DocBlockLayoutInput): DocBlockContentLayout {
  const chars = input.node.content.flatMap((child, index) => input.layoutChild(child, index, input.width).chars ?? []);
  return {
    ...input.measureParagraph(input.node, input.width, chars, input.path),
    canRefreshPaint: input.path.length === 1,
    relativePaths: input.path.length === 1 && input.node.content.every((child) => child.type === 'text'),
  };
}

/** Inline text owns its shaping request independently of its enclosing paragraph. */
export function layoutDocText(input: DocBlockLayoutInput): DocBlockContentLayout {
  return { lines: [], height: 0, chars: input.measureInline(input.node, input.path[input.path.length - 1], input.parent) };
}
