import { cloneRichDocument } from './cloneRichDocument';
import { DocNodeRegistry } from './DocNodeRegistry';
import { isCollapsed, normalizeSelection, resolveNode, type DocTextRange } from './DocTextRange';
import { type DocClipboardFragment } from './DocClipboardFragment';
import { type RichDocNode } from './RichDocNode';

/** A captured immutable selection that can be checked again after a host clipboard write. */
export interface DocTextClipboardSelection {
  readonly fragment: DocClipboardFragment;
  readonly selection: DocTextRange;
  readonly signature: string;
}

/** Captures selected text blocks, preserving boundary paragraphs even for a separator-only range. */
export function readDocTextClipboardSelection(
  document: RichDocNode[],
  selection: DocTextRange,
  nodes: DocNodeRegistry,
): DocTextClipboardSelection | null {
  if (isCollapsed(selection)) return null;
  const { start, end } = normalizeSelection(selection);
  const startBlock = start.path.slice(0, -1),
    endBlock = end.path.slice(0, -1);
  const parent = startBlock.slice(0, -1);
  if (startBlock.length !== endBlock.length || !parent.every((value, index) => value === endBlock[index])) return null;
  const siblings = parent.length ? resolveNode(document, parent)?.content : document;
  if (!siblings) return null;
  const first = startBlock.at(-1)!,
    last = endBlock.at(-1)!;
  const blocks: RichDocNode[] = [];
  for (let index = first; index <= last; index++) {
    const block = siblings[index];
    if (!block || !nodes.isBlockType(block.type)) return null;
    const from = index === first ? start.path.at(-1)! : 0;
    const to = index === last ? end.path.at(-1)! : block.content.length - 1;
    const content: RichDocNode[] = [];
    for (let child = from; child <= to; child++) {
      const node = block.content[child];
      if (!node || !nodes.isTextType(node.type)) return null;
      const text: unknown = Reflect.get(node, 'text');
      if (typeof text !== 'string') return null;
      const begin = index === first && child === from ? start.offset : 0;
      const finish = index === last && child === to ? end.offset : text.length;
      const selected = cloneRichDocument([node])[0];
      Reflect.set(selected, 'text', text.slice(begin, finish));
      content.push(selected);
    }
    blocks.push(...cloneRichDocument([{ ...block, content } as RichDocNode]));
  }
  if (!blocks.length || (blocks.length === 1 && blocks[0].content.every((node) => Reflect.get(node, 'text') === '')))
    return null;
  return {
    fragment: { blocks },
    signature: JSON.stringify(blocks),
    selection: {
      anchor: { ...selection.anchor, path: [...selection.anchor.path] },
      head: { ...selection.head, path: [...selection.head.path] },
    },
  };
}
