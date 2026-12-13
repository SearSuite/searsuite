import { concatImmutableQueryArrays } from '@searsuite/sear-assembly-commands';
import { cloneRichDocument, type RichDocNode } from '@searsuite/sear-domain-doc';
import { type NodeSchema, type RichDocRootDraft } from '@searsuite/sear-domain-ot';
import { PersistentBPlusTree } from '@searsuite/sear-foundation-common';

/** History retains only a tree root. The current editor also needs a frozen array for plugin APIs. */
export interface DocumentVersion {
  readonly tree: PersistentBPlusTree<NodeSchema>;
  readonly id: symbol;
  readonly parent?: symbol;
  readonly changed: readonly number[];
}

const committed = new WeakMap<object, DocumentVersion>();
const staged = new WeakMap<object, DocumentVersion>();

function project(tree: DocumentVersion['tree']): RichDocNode[] {
  const nodes = new Array<RichDocNode>(tree.length);
  tree.forEachInRange(0, Infinity, (node, index) => (nodes[index] = node as RichDocNode));
  Object.freeze(nodes);
  return nodes;
}

function version(nodes: RichDocNode[]): DocumentVersion {
  return { tree: PersistentBPlusTree.from<NodeSchema>(nodes, () => 1), id: Symbol(), changed: [] };
}

export function captureDocument(nodes: RichDocNode[]): DocumentVersion {
  return committed.get(nodes) ?? version(cloneRichDocument(nodes));
}

export function exportDocument(value: DocumentVersion): RichDocNode[] {
  return cloneRichDocument(project(value.tree));
}

export function registerCommittedDocument(nodes: RichDocNode[]): void {
  if (!committed.has(nodes)) committed.set(nodes, version(nodes));
}

export function stagedDocument(value: object): DocumentVersion | undefined {
  return staged.get(value);
}

export function detachDocument(value: DocumentVersion, detach: (node: NodeSchema) => NodeSchema): RichDocNode[] {
  let tree = value.tree;
  for (const rank of value.changed) tree = tree.set(rank, detach(tree.at(rank)!.value));
  const nodes = concatImmutableQueryArrays(tree.leaves()) as RichDocNode[];
  committed.set(nodes, { ...value, tree });
  return nodes;
}

/** A private candidate per transaction. Never retain a previous version through its change metadata. */
export function createDocumentDraft(nodes: RichDocNode[], count: number): RichDocRootDraft | undefined {
  const base = committed.get(nodes);
  // Bulk replacements use the linear array builder instead of repeatedly shifting pending ranks.
  if (!base || count > 128) return undefined;
  let tree = base.tree;
  let changed = new Set<number>();
  let structural = false;
  return {
    get: (rank) => tree.at(rank)?.value,
    set(rank, node) {
      tree = tree.set(rank, node);
      changed.add(rank);
    },
    splice(index, remove, insert) {
      const rank = index < 0 ? Math.max(0, tree.length + index) : Math.min(index, tree.length);
      const removed = remove && rank < tree.length ? [tree.at(rank)!.value] : [];
      const delta = Number(insert !== undefined) - removed.length;
      if (delta) {
        structural = true;
        changed = new Set(
          [...changed].filter((i) => i < rank || i >= rank + removed.length).map((i) => (i < rank ? i : i + delta)),
        );
      }
      if (insert !== undefined) {
        tree = removed.length ? tree.set(rank, insert) : tree.insert(rank, insert);
        changed.add(rank);
      } else if (removed.length) tree = tree.remove(rank);
      return removed;
    },
    finish(materialize) {
      for (const rank of changed) tree = tree.set(rank, materialize(tree.at(rank)!.value));
      const result = project(tree);
      staged.set(result, { tree, id: Symbol(), changed: [...changed], ...(!structural ? { parent: base.id } : {}) });
      return result;
    },
  };
}

export function documentsEqual(left: DocumentVersion, right: DocumentVersion): boolean {
  if (left === right) return true;
  if (left.tree.length !== right.tree.length) return false;
  const equalAt = (rank: number) => {
    const a = left.tree.at(rank)!.value;
    const b = right.tree.at(rank)!.value;
    return a === b || JSON.stringify(a) === JSON.stringify(b);
  };
  if (right.parent === left.id) return right.changed.every(equalAt);
  for (let i = 0; i < left.tree.length; i++) if (!equalAt(i)) return false;
  return true;
}
