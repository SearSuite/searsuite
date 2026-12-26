import {
  DocNodeRegistry, docPathsEqual, getTextNodeLength, resolveNode, resolveTextContent,
  type DocCursorPos, type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { type NodeSchema } from '@searsuite/sear-domain-ot';
import { type DocCommandContext } from '../DocCommand';
import { type DocTransaction } from '../DocTransaction';
import { findDocTextPath } from './findDocTextPath';

/**
 * Replace a fully selected sequence of flow blocks with a writable default block.
 * A single leaf can also span an entire container, so run this before inline editing.
 */
export function replaceSelectedFlow(
  tr: DocTransaction, state: DocCommandContext, start: DocCursorPos, end: DocCursorPos, text: string,
): boolean {
  const { nodes, pendingDoc: document, createNodeId } = state;
  const first = start.path[0], last = end.path[0];
  if (!nodes || start.offset || !(nodes.isFlowContainer(document[first]?.type) ||
    nodes.isFlowContainer(document[last]?.type))) return false;
  if (!docPathsEqual(findDocTextPath(document, 'first', nodes, [first]) ?? [], start.path) ||
      !docPathsEqual(findDocTextPath(document, 'last', nodes, [last]) ?? [], end.path) ||
      end.offset !== getTextNodeLength(document, end.path)) return false;
  const paragraph = {
    type: nodes.requireDefaultBlockType(), id: createNodeId?.(),
    content: [{ type: nodes.requireDefaultTextType(), id: createNodeId?.(), text }],
  };
  for (let rank = last; rank > first; rank--) tr.deleteNode([rank], document[rank]);
  tr.replaceNode([first], document[first], paragraph);
  const head = { path: [first, 0], offset: text.length };
  tr.setTextSelection({ anchor: head, head });
  return true;
}

/** Replaces a selection spanning text nodes while retaining content after its end. */
export function replaceAcrossTextNodes(
  tr: DocTransaction,
  state: DocCommandContext,
  start: DocCursorPos,
  end: DocCursorPos,
  replacement: string,
): boolean {
  const { pendingDoc: doc, nodes } = state;
  const startBlockPath = start.path.slice(0, -1);
  const endBlockPath = end.path.slice(0, -1);
  const startParagraph = resolveNode(doc, startBlockPath);
  const endParagraph = resolveNode(doc, endBlockPath);
  const startNodeIndex = start.path.at(-1)!;
  const endNodeIndex = end.path.at(-1)!;
  const startContent = startParagraph?.content;
  const endContent = endParagraph?.content;
  const registry = nodes ?? DocNodeRegistry;
  if (
    !startContent ||
    !endContent ||
    !startParagraph ||
    !endParagraph ||
    !registry.isBlockType(startParagraph.type) ||
    !registry.isBlockType(endParagraph.type)
  )
    return false;
  const startNode = startContent[startNodeIndex];
  const endNode = endContent[endNodeIndex];
  if (!startNode || !endNode || !registry.isTextType(startNode.type) || !registry.isTextType(endNode.type))
    return false;

  // Only explicitly transparent wrappers can be crossed. Cell and embedded editor scopes stay isolated.
  let depth = 0;
  while (depth < startBlockPath.length && startBlockPath[depth] === endBlockPath[depth]) depth++;
  const canCross = (path: number[]) => {
    for (let index = depth; index < path.length - 1; index++) {
      const owner = resolveNode(doc, path.slice(0, index + 1));
      if (!owner || !nodes?.isFlowContainer(owner.type)) return false;
    }
    return true;
  };
  if (!canCross(startBlockPath) || !canCross(endBlockPath)) return false;

  const trailingNodes: NodeSchema[] = [];
  const endText = resolveTextContent(doc, end.path).slice(end.offset);
  if (endText) trailingNodes.push({ ...endNode, text: endText } as NodeSchema);
  trailingNodes.push(...endContent.slice(endNodeIndex + 1));

  const selectedStartText = resolveTextContent(doc, start.path).slice(start.offset);
  if (selectedStartText) tr.deleteText(start.path, start.offset, selectedStartText);
  for (let index = startContent.length - 1; index > startNodeIndex; index--) {
    tr.deleteNode([...startBlockPath, index], startContent[index]);
  }
  if (depth < startBlockPath.length) {
    // Trim the left edge bottom-up. At the fork remove only covered siblings.
    for (let level = startBlockPath.length - 1; level >= depth; level--) {
      const parent = startBlockPath.slice(0, level);
      const children = level ? resolveNode(doc, parent)!.content : doc;
      const last = level === depth ? endBlockPath[level] : children.length - 1;
      for (let index = last; index > startBlockPath[level]; index--)
        tr.deleteNode([...parent, index], children[index]);
    }
    // Keep descendants after the end paragraph. Matching ancestors absorb their siblings.
    let tail: NodeSchema[] = [];
    for (let level = endBlockPath.length - 1; level > depth; level--) {
      const owner = resolveNode(doc, endBlockPath.slice(0, level))!;
      tail.push(...owner.content.slice(endBlockPath[level] + 1));
      if (!tail.length) continue;
      const path = startBlockPath.slice(0, level);
      if (level < startBlockPath.length && resolveNode(doc, path)?.type === owner.type) {
        tail.forEach((child, rank) => tr.insertNode([...path, startBlockPath[level] + 1 + rank], child));
        tail = [];
      } else tail = [{ ...owner, content: tail }];
    }
    const prefix = startBlockPath.slice(0, depth);
    tail.forEach((child, rank) => tr.insertNode([...prefix, startBlockPath[depth] + 1 + rank], child));
  }
  if (replacement) tr.insertText(start.path, start.offset, replacement);
  trailingNodes.forEach((node, index) => {
    tr.insertNode([...startBlockPath, startNodeIndex + 1 + index], node);
  });
  const cursor = { path: [...start.path], offset: start.offset + replacement.length };
  tr.setTextSelection({ anchor: cursor, head: cursor });
  return true;
}
