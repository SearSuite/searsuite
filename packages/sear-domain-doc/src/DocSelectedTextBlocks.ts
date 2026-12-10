import { DocNodeRegistry } from './DocNodeRegistry';
import { compareCursor, isCollapsed, normalizeSelection, type DocSelection } from './DocSelection';
import { docTextFlowOffset, readDocTextFlow } from './DocTextFlow';
import { type RichDocNode } from './RichDocNode';

/** A registered text block covered by a logical document selection. */
export interface DocSelectedTextBlock {
  readonly path: number[];
  readonly node: RichDocNode;
}

/** Reads covered text blocks; an end cursor at the next block start excludes that block. */
export function readSelectedDocTextBlocks(
  document: RichDocNode[],
  selection: DocSelection,
  nodes?: DocNodeRegistry,
): DocSelectedTextBlock[] {
  const { start, end } = normalizeSelection(selection);
  const startPath = start.path.slice(0, -1),
    endPath = end.path.slice(0, -1);
  const endFlow = readDocTextFlow(document, end);
  const excludeEnd =
    !isCollapsed(selection) &&
    compareCursor({ path: startPath, offset: 0 }, { path: endPath, offset: 0 }) !== 0 &&
    endFlow !== null &&
    docTextFlowOffset(endFlow, end) === 0;
  const registry = nodes ?? DocNodeRegistry;
  const selected: DocSelectedTextBlock[] = [];
  function visit(children: RichDocNode[], parentPath: number[]): void {
    const startIndex = parentPath.every((value, index) => value === start.path[index])
      ? start.path[parentPath.length] ?? 0
      : 0;
    const endIndex = parentPath.every((value, index) => value === end.path[index])
      ? end.path[parentPath.length] ?? children.length - 1
      : children.length - 1;
    for (let index = Math.max(0, startIndex); index <= Math.min(children.length - 1, endIndex); index++) {
      const node = children[index];
      const path = [...parentPath, index];
      if (registry.isBlockType(node.type) && node.content.some((child) => registry.isTextType(child.type))) {
        const afterStart = compareCursor({ path, offset: 0 }, { path: startPath, offset: 0 }) >= 0;
        const beforeEnd = compareCursor({ path, offset: 0 }, { path: endPath, offset: 0 });
        if (afterStart && (beforeEnd < 0 || (beforeEnd === 0 && !excludeEnd))) selected.push({ path, node });
      } else visit(node.content, path);
    }
  }
  visit(document, []);
  return selected;
}
