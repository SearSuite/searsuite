import {
  DocNodeRegistry,
  resolveNode,
  resolveTextContent,
  type DocClipboardFragment,
  type DocCursorPos,
} from '@searsuite/sear-domain-doc';
import { cloneDocNodeWithFreshIds } from './cloneDocNodeWithFreshIds';
import { findDocTextPath } from './findDocTextPath';
import { type DocCommandContext } from '../DocCommand';
import { type DocTransaction } from '../DocTransaction';

/** Inserts complete portable blocks between a prefix and suffix of an editable paragraph. */
export function insertDocStructuredFragment(
  transaction: DocTransaction,
  state: DocCommandContext,
  fragment: DocClipboardFragment,
  position: DocCursorPos,
): DocTransaction {
  const document = state.pendingDoc,
    nodes = state.nodes ?? new DocNodeRegistry();
  const blockPath = position.path.slice(0, -1),
    block = resolveNode(document, blockPath);
  const leaf = resolveNode(document, position.path);
  if (!block || !leaf || !nodes.isTextType(leaf.type)) return transaction;
  const parent = blockPath.slice(0, -1),
    rank = blockPath.at(-1)!,
    textIndex = position.path.at(-1)!;
  if (fragment.boundary === 'blocks' && !parent.length && !position.offset && !textIndex &&
      block.content.some((node) => Reflect.get(node, 'text'))) {
    fragment.blocks.forEach((source, index) =>
      transaction.insertNode([rank + index], cloneDocNodeWithFreshIds(source, state.createNodeId)));
    const caret = { path: [rank + fragment.blocks.length, 0], offset: 0 };
    return transaction.setTextSelection({ anchor: caret, head: caret });
  }
  // A range ending at the start of the next flow item includes its empty boundary.
  // Reuse the surviving item's text as that boundary instead of nesting a new flow.
  const source = fragment.blocks[0], items = source.content;
  if (fragment.boundary === 'text' && fragment.blocks.length === 1 && nodes.isFlowContainer(source.type) &&
      items && items.length > 1 && !position.offset && !textIndex && rank === 0 && parent.length) {
    const flowPath = parent.slice(0, -1), itemIndex = parent.at(-1)!;
    const flow = resolveNode(document, flowPath), end = items.at(-1)!;
    const edge = end.content?.[0];
    if (flow?.type === source.type && flow.content[itemIndex]?.type === end.type &&
        end.content?.length === 1 && edge && nodes.textBlock(edge.type) &&
        edge.content?.every((node) => nodes.isTextType(node.type) && !Reflect.get(node, 'text'))) {
      transaction.replaceNode(blockPath, block, { ...block, type: edge.type, attrs: edge.attrs ?? {} });
      items.slice(0, -1).forEach((item, index) =>
        transaction.insertNode([...flowPath, itemIndex + index], cloneDocNodeWithFreshIds(item, state.createNodeId)));
      const caret = { path: [...flowPath, itemIndex + items.length - 1, 0, 0], offset: 0 };
      return transaction.setTextSelection({ anchor: caret, head: caret });
    }
  }
  // A cleared top-level paragraph is the insertion slot for structured text, including a just-cut flow.
  if (!parent.length && block.content.every((child) => nodes.isTextType(child.type) && !Reflect.get(child, 'text')) &&
      (fragment.boundary === 'blocks' || fragment.blocks.some((entry) => nodes.isFlowContainer(entry.type)))) {
    const blocks = fragment.blocks.map((source) => nodes.create(cloneDocNodeWithFreshIds(source, state.createNodeId)));
    const last = findDocTextPath(blocks, 'last', nodes);
    if (!last) return transaction;
    transaction.replaceNode(blockPath, block, blocks[0]);
    blocks.slice(1).forEach((next, index) => transaction.insertNode([rank + index + 1], next));
    const caret = { path: [rank + last[0], ...last.slice(1)], offset: resolveTextContent(blocks, last).length };
    return transaction.setTextSelection({ anchor: caret, head: caret });
  }
  const suffix = resolveTextContent(document, position.path).slice(position.offset);
  const trailing = block.content.slice(textIndex + 1);
  if (suffix) transaction.deleteText(position.path, position.offset, suffix);
  for (let index = block.content.length - 1; index > textIndex; index--)
    transaction.deleteNode([...blockPath, index], block.content[index]);
  fragment.blocks.forEach((source, index) =>
    transaction.insertNode([...parent, rank + index + 1], cloneDocNodeWithFreshIds(source, state.createNodeId)));
  const after = nodes.create({
    type: block.type,
    attrs: block.attrs,
    ...(state.createNodeId ? { id: state.createNodeId() } : {}),
    content: [{ type: leaf.type, text: suffix, attrs: leaf.attrs }, ...trailing],
  });
  const next = rank + fragment.blocks.length + 1;
  transaction.insertNode([...parent, next], after);
  const caret = { path: [...parent, next, 0], offset: 0 };
  return transaction.setTextSelection({ anchor: caret, head: caret });
}
