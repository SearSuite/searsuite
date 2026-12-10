import { DocNodeRegistry, resolveNode, type RichDocNode } from '@searsuite/sear-domain-doc';

/** Finds an edge text leaf through the editor's registered schema, including nested containers. */
export function findDocTextPath(
  document: RichDocNode[],
  side: 'first' | 'last',
  nodes?: DocNodeRegistry,
  parentPath: number[] = [],
): number[] | null {
  const children = parentPath.length ? resolveNode(document, parentPath)?.content : document;
  if (!children) return null;
  const registry = nodes ?? DocNodeRegistry;
  const step = side === 'first' ? 1 : -1;
  for (let index = side === 'first' ? 0 : children.length - 1; index >= 0 && index < children.length; index += step) {
    const path = [...parentPath, index];
    if (registry.isTextType(children[index].type)) return path;
    const nested = findDocTextPath(document, side, nodes, path);
    if (nested) return nested;
  }
  return null;
}

/** Finds the adjacent leaf by walking siblings and ancestors, without scanning preceding document blocks. */
export function findAdjacentDocTextPath(
  document: RichDocNode[],
  path: number[],
  direction: -1 | 1,
  nodes?: DocNodeRegistry,
): number[] | null {
  const registry = nodes ?? DocNodeRegistry;
  for (let depth = path.length - 1; depth >= 0; depth--) {
    const parentPath = path.slice(0, depth);
    const siblings = parentPath.length ? resolveNode(document, parentPath)?.content : document;
    if (!siblings) continue;
    for (let index = path[depth] + direction; index >= 0 && index < siblings.length; index += direction) {
      const candidate = [...parentPath, index];
      if (registry.isTextType(siblings[index].type)) return candidate;
      const nested = findDocTextPath(document, direction < 0 ? 'last' : 'first', nodes, candidate);
      if (nested) return nested;
    }
  }
  return null;
}
