import {
  DocNodeRegistry,
  docPathsEqual,
  resolveNode,
  resolveTextContent,
  type DocCursorPos,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { RichDocOTActionName, type RichDocOTOperation } from '@searsuite/sear-domain-ot';
import { createDocSelectionOTStep } from '../DocSelectionChangeMap';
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
  // A join moves the leaves. Mapping after the delete alone would discard their other carets.
  const operations: RichDocOTOperation[] = [{ p: blockPath, [RichDocOTActionName.NodeDelete]: current }];
  current.content.forEach((node, index) => {
    operations.push({ p: [...previousPath, previous.content.length + index], [RichDocOTActionName.NodeInsert]: node });
  });
  const step = createDocSelectionOTStep(operations);
  const map = (point: DocCursorPos, after: RichDocNode[]) => docPathsEqual(point.path.slice(0, -1), blockPath)
    ? { ...point, path: [...previousPath, previous.content.length + point.path.at(-1)!] }
    : step.mapTextPosition!(point, after);
  transaction.addStep({
    ...step, mapTextPosition: map,
    mapTextRange: ({ anchor, head }, after) => ({ anchor: map(anchor, after) ?? anchor, head: map(head, after) ?? head }),
  });
  transaction.setTextSelection({ anchor: cursor, head: cursor });
  return true;
}
