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
): boolean {
  const blockPath = position.path.slice(0, -1);
  const block = resolveNode(document, blockPath);
  const textNode = resolveNode(document, position.path);
  const registry = nodes ?? DocNodeRegistry;
  if (!block || !textNode || !registry.isBlockType(block.type) || typeof Reflect.get(textNode, 'text') !== 'string')
    return false;
  const textIndex = position.path.at(-1)!;
  const tail = resolveTextContent(document, position.path).slice(position.offset);
  const following = block.content.slice(textIndex + 1);
  if (tail) transaction.deleteText(position.path, position.offset, tail);
  for (let index = following.length - 1; index >= 0; index--) {
    transaction.deleteNode([...blockPath, textIndex + 1 + index], following[index]);
  }
  const newBlockPath = [...blockPath.slice(0, -1), blockPath.at(-1)! + 1];
  const rightText = { ...textNode, id: createNodeId?.(), text: tail } as NodeSchema;
  transaction.insertNode(newBlockPath, { ...block, id: createNodeId?.(), content: [rightText, ...following] });
  const cursor = { path: [...newBlockPath, 0], offset: 0 };
  transaction.setSelection({ anchor: cursor, head: cursor });
  return true;
}
