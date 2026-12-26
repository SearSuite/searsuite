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
  // Local edits copy inline runs. Across wrappers, retain the selected branches and their semantic owners.
  const parent = startBlock.slice(0, -1);
  const sameParent = startBlock.length === endBlock.length && parent.every((value, index) => value === endBlock[index]);
  const depth = sameParent ? parent.length : 0;
  const siblings = depth ? resolveNode(document, parent)?.content : document;
  if (!siblings) return null;
  const slice = (node: RichDocNode, level: number, left: boolean, right: boolean): RichDocNode | null => {
    if (nodes.isTextType(node.type)) {
      const text = Reflect.get(node, 'text');
      if (typeof text !== 'string') return null;
      const selected = nodes.createShallow(node);
      Reflect.set(selected, 'text', text.slice(left ? start.offset : 0, right ? end.offset : text.length));
      return selected;
    }
    if (!nodes.isBlockType(node.type) && !nodes.isFlowContainer(node.type)) return null;
    const from = left ? start.path[level] : 0;
    const to = right ? end.path[level] : node.content.length - 1;
    const content: RichDocNode[] = [];
    for (let rank = from; rank <= to; rank++) {
      const child = node.content[rank];
      if (!child) return null;
      const part = slice(child, level + 1, left && rank === from, right && rank === to);
      if (!part) return null;
      content.push(part);
    }
    const result = nodes.createShallow(node);
    result.content = content;
    return result;
  };
  const blocks: RichDocNode[] = [];
  const first = start.path[depth], last = end.path[depth];
  for (let index = first; index <= last; index++) {
    const block = siblings[index];
    if (!block || !nodes.isBlockType(block.type)) return null;
    const copy = slice(block, depth + 1, index === first, index === last);
    if (!copy) return null;
    blocks.push(copy);
  }
  if (!blocks.length || (blocks.length === 1 && !nodes.isFlowContainer(blocks[0].type) && blocks[0].content.every((node) => Reflect.get(node, 'text') === '')))
    return null;
  return {
    fragment: { blocks: cloneRichDocument(blocks) },
    signature: JSON.stringify(blocks),
    selection: {
      anchor: { ...selection.anchor, path: [...selection.anchor.path] },
      head: { ...selection.head, path: [...selection.head.path] },
    },
  };
}
