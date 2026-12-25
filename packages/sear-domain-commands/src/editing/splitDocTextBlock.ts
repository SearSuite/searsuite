import {
  DocNodeRegistry,
  resolveNode,
  resolveTextContent,
  type DocCursorPos,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { type NodeSchema } from '@searsuite/sear-domain-ot';
import { type DocTransaction } from '../DocTransaction';

/** Splits one registered text block, retaining inline and block attributes in the new block. */
export function splitDocTextBlock(
  transaction: DocTransaction,
  document: RichDocNode[],
  position: DocCursorPos,
  nodes?: DocNodeRegistry,
  createNodeId?: () => string,
  lines: readonly string[] = ['', ''],
): boolean {
  const blockPath = position.path.slice(0, -1);
  const block = resolveNode(document, blockPath);
  const textNode = resolveNode(document, position.path);
  const registry = nodes ?? DocNodeRegistry;
  if (!block || !textNode || !registry.isBlockType(block.type) || typeof Reflect.get(textNode, 'text') !== 'string')
    return false;
  const policy = nodes?.textBlock(block.type);
  const nextBlock = policy?.exitOnSplit && nodes
    ? nodes.convertTextBlock(block, nodes.requireDefaultBlockType()) : block;
  if (nextBlock !== block && lines.length === 2 && !lines[0] && !lines[1]) {
    const atStart = block.content.every((run, index) => index >= position.path.at(-1)! || !Reflect.get(run, 'text'));
    if (atStart && position.offset === 0) {
      if (block.content.every((run) => !Reflect.get(run, 'text'))) {
        transaction.replaceNode(blockPath, block, nextBlock);
        return true;
      }
      const caret = { path: [...blockPath, 0], offset: 0 };
      transaction.insertNode(blockPath, {
        ...nextBlock, id: createNodeId?.(),
        content: [{ type: registry.requireDefaultTextType(), id: createNodeId?.(), text: '' }],
      });
      transaction.setTextSelection({ anchor: caret, head: caret });
      return true;
    }
  }
  const textIndex = position.path.at(-1)!;
  const tail = resolveTextContent(document, position.path).slice(position.offset);
  const following = block.content.slice(textIndex + 1);
  if (tail) transaction.deleteText(position.path, position.offset, tail);
  for (let index = following.length - 1; index >= 0; index--) {
    transaction.deleteNode([...blockPath, textIndex + 1 + index], following[index]);
  }
  if (lines[0]) transaction.insertText(position.path, position.offset, lines[0]);
  const parent = blockPath.slice(0, -1);
  const index = blockPath.at(-1)!;
  const last = lines.length - 1;
  for (let i = 1; i <= last; i++) {
    const text = i === last ? lines[i] + tail : lines[i];
    const run = { ...textNode, id: createNodeId?.(), text } as NodeSchema;
    const content = i === last ? [run, ...following] : [run];
    transaction.insertNode([...parent, index + i], { ...nextBlock, id: createNodeId?.(), content });
  }
  const cursor = { path: [...parent, index + last, 0], offset: lines[last].length };
  transaction.setTextSelection({ anchor: cursor, head: cursor });
  return true;
}
