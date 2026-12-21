import {
  DocNodeRegistry,
  resolveNode,
  resolveTextContent,
  type DocCursorPos,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { type DocTransaction } from '../DocTransaction';

/** Removes one block separator while moving complete inline nodes through reversible OT. */
export function joinDocTextBlocks(
  transaction: DocTransaction,
  document: RichDocNode[],
  position: DocCursorPos,
  nodes?: DocNodeRegistry,
): boolean {
  const blockPath = position.path.slice(0, -1);
  const blockIndex = blockPath.at(-1) ?? 0;
  if (blockIndex <= 0) return false;
  const parentPath = blockPath.slice(0, -1);
  const siblings = parentPath.length ? resolveNode(document, parentPath)?.content : document;
  const current = siblings?.[blockIndex];
  const previous = siblings?.[blockIndex - 1];
  if (!current || !previous) return false;
  const registry = nodes ?? DocNodeRegistry;
  if (!registry.isBlockType(current.type) || !registry.isBlockType(previous.type)) return false;
  // Nested block containers (for example tables) are never joined into an inline text block.
  let previousTextIndex = previous.content.length - 1;
  while (previousTextIndex >= 0 && typeof Reflect.get(previous.content[previousTextIndex], 'text') !== 'string') {
    previousTextIndex--;
  }
  if (previousTextIndex < 0 || !current.content.some((node) => typeof Reflect.get(node, 'text') === 'string'))
    return false;
  const previousPath = [...parentPath, blockIndex - 1];
  const cursor = {
    path: [...previousPath, previousTextIndex],
    offset: resolveTextContent(document, [...previousPath, previousTextIndex]).length,
  };
  transaction.deleteNode(blockPath, current);
  current.content.forEach((node, index) => {
    transaction.insertNode([...previousPath, previous.content.length + index], node);
  });
  transaction.setTextSelection({ anchor: cursor, head: cursor });
  return true;
}
