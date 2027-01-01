import { DocBlockMovePlan } from '../../blockInteraction/DocBlockMovePlan';
import {
  type DocCursorPos, getPrimaryDocTextRange, docPathsEqual, isDocTextSelection, DocListAttribute, DocListKind, ListNode, ListItemNode, isDocBlockSelection, isDocSelectionCaret, resolveNode, resolveTextContent,
  type RichDocNode, type Schema, type DocNodeRegistry,
} from '@searsuite/sear-domain-doc';
import { type DocCommand, editAfterSelectionDeletion, type DocCommandContext, cloneDocNodeWithFreshIds, type DocTransaction } from '@searsuite/sear-domain-commands';
import { type DocEditIntent } from '../../input/DocEditingStatePlugin';

/** An item interval relative to one semantic list, before editing. */
export interface ListRange {
  readonly path: number[];
  readonly from: number;
  readonly to: number;
}

/** Editing intents owned by the list contribution. */
export enum ListAction {
  Bullet = 'bullet', Ordered = 'ordered', Indent = 'indent', Outdent = 'outdent',
  Restart = 'restart', Remove = 'remove', Up = 'up', Down = 'down', Delete = 'delete',
  Duplicate = 'duplicate', Split = 'split',
}

/** Resolves the innermost item or a contiguous sibling selection, never crossing table boundaries. */
export function listRange(document: RichDocNode[], state: DocCommandContext['selectionState']): ListRange | undefined {
  const selected = state?.selections[0];
  if (!state || !selected || state.selections.length !== 1) return;
  if (isDocBlockSelection(selected)) {
    const path = [...selected.parentPath];
    if (path.length && resolveNode(document, path)?.type === ListNode.nodeType)
      return { path, from: selected.from, to: selected.to };
    return;
  }
  if (!isDocTextSelection(selected) || selected.draft) return;
  const range = selected;
  const a = range.anchor.path, b = range.head.path;
  for (let depth = a.length - 3; depth >= 1; depth--) {
    const path = a.slice(0, depth);
    if (path.some((value, index) => b[index] !== value) || resolveNode(document, path)?.type !== ListNode.nodeType) continue;
    return { path, from: Math.min(a[depth], b[depth]), to: Math.max(a[depth], b[depth]) + 1 };
  }
  return;
}

type Block = RichDocNode;
const kindOf = (node: Block) => node.attrs[DocListAttribute.Kind] as DocListKind;
const item = (node: Block) => node.type === ListItemNode.nodeType;

/** Immutable subtree planner. Only the affected root interval is written through DocTransaction. */
class ListPlan {
  readonly #state: DocCommandContext;
  readonly #nodes: DocNodeRegistry;
  readonly #transaction: DocTransaction;
  constructor(transaction: DocTransaction, state: DocCommandContext) {
    this.#transaction = transaction;
    this.#state = state;
    this.#nodes = state.nodes!;
  }

  #copy(node: Block, content: Block[], overrides: Partial<Schema> = {}): Block {
    const result = this.#nodes.createShallow({ ...node, ...overrides });
    result.content = content;
    return result;
  }

  #node(type: string, content: Block[], attrs: Record<string, unknown> = {}): Block {
    const block = this.#nodes.createShallow({ type, attrs, id: this.#state.createNodeId?.() });
    block.content = content;
    return block;
  }

  #list(kind: DocListKind, children: Block[], start = 1): Block {
    return this.#node(ListNode.nodeType, children, kind === DocListKind.Ordered ? { kind, start } : { kind });
  }

  #replace(path: number[], count: number, next: Block[], focus: Block, offset = 0, leaf = 0): DocTransaction {
    const document = this.#state.pendingDoc;
    const rank = path.at(-1)!;
    const parentPath = path.slice(0, -1);
    const siblings = parentPath.length ? resolveNode(document, parentPath)!.content : document;
    // Only cascade removal when deleting the last child would leave an invalid empty container.
    if (parentPath.length && !next.length && siblings.length === count)
      return this.#replace(parentPath, 1, [], focus, offset, leaf);
    const tx = this.#transaction;
    if (!parentPath.length && !next.length && document.length === count) {
      const empty = this.#node(this.#nodes.requireDefaultTextType(), []);
      if ('text' in empty) empty.text = '';
      focus = this.#node(this.#nodes.requireDefaultBlockType(), [empty]);
      next = [focus];
    }
    if (count === 1 && next.length) tx.replaceNode(path, siblings[rank], next[0]);
    else {
      for (let i = count - 1; i >= 0; i--) tx.deleteNode([...parentPath, rank + i], siblings[rank + i]);
      if (next.length) tx.insertNode(path, next[0]);
    }
    next.slice(1).forEach((node, i) => tx.insertNode([...parentPath, rank + i + 1], node));
    const seek = (node: Block, path: number[], target: Block): number[] | undefined => {
      if (node === target) return path;
      for (const [index, child] of node.content.entries()) {
        const result = seek(child, [...path, index], target);
        if (result) return result;
      }
      return undefined;
    };
    const locate = (target: Block) => {
      for (const [index, block] of next.entries()) {
        const found = seek(block, [...parentPath, rank + index], target);
        if (found) return found;
      }
      return undefined;
    };
    // Structural edits retain text blocks by identity, including reverse ranges and styled runs.
    const range = this.#state.selectionState && getPrimaryDocTextRange(this.#state.selectionState);
    if (range) {
      const project = (point: DocCursorPos) => {
        const body = resolveNode(document, point.path.slice(0, -1));
        const mapped = body && locate(body);
        return mapped && { ...point, path: [...mapped, point.path.at(-1)!] };
      };
      const selections = this.#state.selectionState;
      if (selections && selections.selections.length > 1 && this.#state.selectionRegistry) {
        const items = selections.selections.flatMap((item) => {
          if (!isDocTextSelection(item)) return [];
          const anchor = project(item.anchor), head = project(item.head);
          return anchor && head ? [{ ...item, anchor, head }] : [];
        });
        if (items.length === selections.selections.length) {
          const registry = this.#state.selectionRegistry;
          const primary = items.find((item) => item.id === selections.primary?.selectionId);
          return tx.setSelection(registry.withPrimary(items, primary
            ? { selectionId: primary.id, ...registry.bounds(primary) } : null));
        }
      }
      const anchor = project(range.anchor);
      const head = docPathsEqual(range.anchor.path, range.head.path)
        ? anchor && { ...anchor, offset: range.head.offset } : project(range.head);
      if (anchor && head) return tx.setTextSelection({ anchor, head });
    }
    const found = locate(focus);
    if (!found) return tx;
    let node = focus;
    while (!this.#nodes.textBlock(node.type) && node.content.length) {
      node = node.content[0];
      found.push(0);
    }
    const anchor = { path: [...found, leaf], offset };
    return tx.setTextSelection({ anchor, head: anchor });
  }

  public wrap(kind: DocListKind, consume = false, interval?: { from: number; to: number }) {
    const { pendingDoc: document, textRange: { anchor, head }, selectionState, nodes } = this.#state;
    const block = selectionState?.selections[0];
    if (!block || (isDocTextSelection(block) && block.draft) || (!isDocBlockSelection(block) &&
      (!isDocTextSelection(block) || anchor.path.length !== 2 || head.path.length !== 2))) return this.#transaction;
    const whole = interval ?? (isDocBlockSelection(block) && !block.parentPath.length ? block : undefined);
    const from = whole?.from ?? Math.min(anchor.path[0], head.path[0]);
    const later = anchor.path[0] > head.path[0] ? anchor : head;
    const excludeLast = later.path[0] > from && later.offset === 0 && later.path[1] === 0;
    const to = whole?.to ?? later.path[0] + (excludeLast ? 0 : 1);
    const rows = document.slice(from, to);
    if (!rows.length || !nodes || rows.some((node) => !nodes.textBlock(node.type))) return this.#transaction;
    if (consume) rows[0] = this.#copy(rows[0], [this.#copy(rows[0].content[0], [], { text: '' })]);
    const items = rows.map((row) => this.#node(ListItemNode.nodeType, [row]));
    const previous = document[from - 1];
    if (previous?.type === ListNode.nodeType && kindOf(previous) === kind) {
      return this.#replace([from - 1], rows.length + 1, [this.#copy(previous, [...previous.content, ...items])], rows[0]);
    }
    return this.#replace([from], rows.length, [this.#list(kind, items)], rows[0]);
  }

  /** Moves a subtree into a different sibling sequence using original paths for both edits. */
  public transfer(range: ListRange, destination: readonly number[], boundary: number): DocTransaction {
    const { pendingDoc } = this.#state;
    const origin = resolveNode(pendingDoc, range.path)!;
    const { path, from, to } = range;
    const root = !destination.length;
    const parent = root ? undefined : resolveNode(pendingDoc, [...destination]);
    const creating = parent?.type === ListItemNode.nodeType;
    const size = root ? pendingDoc.length : creating ? 0 : parent?.content.length;
    if ((!root && !creating && parent?.type !== ListNode.nodeType) || size === undefined ||
      !Number.isSafeInteger(boundary) || boundary < 0 || boundary > size ||
      (path.every((part, index) => destination[index] === part) &&
        destination[path.length] >= from && destination[path.length] < to)) return this.#transaction;
    const moving = origin.content.slice(from, to);
    const sharedRoot = path[0] === destination[0];
    // Visit only the union of the two ancestor paths. Empty nested containers disappear with their final item.
    const visit = (node: Block, depth: number, sourceBranch: boolean, targetBranch: boolean): Block | undefined => {
      const children = [...node.content];
      const ranks = new Set<number>();
      if (sourceBranch && path[depth] !== undefined && node !== origin) ranks.add(path[depth]);
      if (targetBranch && destination[depth] !== undefined && node !== parent) ranks.add(destination[depth]);
      for (const rank of [...ranks].sort((a, b) => b - a)) {
        const child = children[rank];
        if (!child) continue;
        const next = visit(child, depth + 1, sourceBranch && path[depth] === rank, targetBranch && destination[depth] === rank);
        children.splice(rank, 1, ...(next ? [next] : []));
      }
      if (node === origin) children.splice(from, to - from);
      if (node === parent) {
        if (creating) children.push(this.#list(kindOf(origin), moving));
        else children.splice(boundary, 0, ...moving);
      }
      return children.length ? this.#copy(node, children) : undefined;
    };
    const source = pendingDoc[path[0]];
    const remaining = visit(source, 1, true, sharedRoot);
    const focus = moving[0].content[0];
    if (sharedRoot) return remaining ? this.#replace([path[0]], 1, [remaining], focus) : this.#transaction;
    // Both addresses refer to the committed tree. Remove first, mapping only the affected root rank.
    const rank = root ? boundary : destination[0];
    const mapped = rank - (!remaining && rank > path[0] ? 1 : 0);
    if (remaining) this.#transaction.replaceNode([path[0]], source, remaining);
    else this.#transaction.deleteNode([path[0]], source);
    if (root) {
      moving.flatMap((entry) => entry.content).forEach((block, index) =>
        this.#transaction.insertNode([mapped + index], block));
      const caret = { path: [mapped, 0], offset: 0 };
      return this.#transaction.setTextSelection({ anchor: caret, head: caret });
    }
    const target = visit(pendingDoc[rank], 1, false, true)!;
    const tx = this.#transaction;
    tx.replaceNode([mapped], pendingDoc[rank], target);
    const cursor = { path: [mapped, ...destination.slice(1), ...(creating ? [parent!.content.length] : []), boundary, 0, 0], offset: 0 };
    return tx.setTextSelection({ anchor: cursor, head: cursor });
  }

  public apply(action: ListAction, range: ListRange, boundary?: number) {
    const { path, from, to } = range;
    const { pendingDoc, textRange: { head } } = this.#state;
    const group = resolveNode(pendingDoc, path)!;
    const left = group.content.slice(0, from), moving = group.content.slice(from, to), right = group.content.slice(to);
    const first = moving[0];
    if (!first || from < 0 || to > group.content.length || !moving.every(item) || !Object.values(ListAction).includes(action)) return this.#transaction;
    const bodyIndex = head.path.length === path.length + 3 && head.path[path.length] === from
      ? head.path[path.length + 1] : 0;
    const focus = first.content[bodyIndex];
    if (!focus || !this.#nodes.textBlock(focus.type)) return this.#transaction;
    const kind = kindOf(group);
    const parent = left.at(-1);
    const caret = head.path.length === path.length + 3 && head.path[path.length] === from &&
      head.path[path.length + 1] === bodyIndex ? head : undefined;
    const offsetInFocus = caret?.offset ?? 0;
    const runIndex = caret?.path.at(-1) ?? 0;
    const update = (children: Block[], target = focus, offset = target === focus ? offsetInFocus : 0) =>
      this.#replace(path, 1, [this.#copy(group, children)], target, offset, target === focus ? runIndex : 0);
    if (boundary !== undefined || action === ListAction.Up || action === ListAction.Down) {
      const at = boundary ?? (action === ListAction.Up ? from - 1 : to + 1);
      if (!Number.isInteger(at) || at < 0 || at > group.content.length || (at >= from && at <= to)) return this.#transaction;
      const plan = new DocBlockMovePlan([{ from, to }], at);
      const tx = this.#transaction;
      for (const move of plan.moves()) tx.moveNode([...path, move.from], move.to);
      const position = { path: [...path, plan.destination, bodyIndex, runIndex], offset: offsetInFocus };
      return tx.setTextSelection({ anchor: position, head: position });
    }
    if (action === ListAction.Duplicate) {
      const copies = moving.map((node) => this.#nodes.create(cloneDocNodeWithFreshIds(node, this.#state.createNodeId)));
      return update([...left, ...moving, ...copies, ...right], copies[0].content[0]);
    }
    if (action === ListAction.Delete) {
      const target = right[0] ?? parent;
      if (target) return update([...left, ...right], target.content[0]);
      const owner = path.length > 1 ? resolveNode(pendingDoc, path.slice(0, -1)) : undefined;
      return this.#replace(path, 1, [], owner?.content[0] ?? pendingDoc[path[0] + 1] ?? pendingDoc[path[0] - 1]);
    }
    if (action === ListAction.Indent) {
      if (!parent) return this.#transaction;
      const children = [...parent.content];
      const last = children.at(-1)!;
      if (last.type === ListNode.nodeType && kindOf(last) === kind)
        children[children.length - 1] = this.#copy(last, [...last.content, ...moving]);
      else children.push(this.#list(kind, moving));
      return update([...left.slice(0, -1), this.#copy(parent, children), ...right]);
    }
    if (action === ListAction.Split) {
      if (!caret || !this.#state.selectionState || !isDocSelectionCaret(this.#state.selectionState)) return this.#transaction;
      const run = head.path.at(-1)!;
      const text = resolveTextContent(pendingDoc, head.path);
      const leaf = focus.content[run];
      if (bodyIndex === 0 && head.offset === 0 && focus.content.slice(0, run).every(node => !Reflect.get(node, 'text'))) {
        // Keep the parent's identity and all of its children together on the right.
        const blank = this.#copy(focus, [this.#copy(leaf, [], { id: this.#state.createNodeId?.(), text: '' })],
          { id: this.#state.createNodeId?.() });
        return update([...left, this.#node(ListItemNode.nodeType, [blank]), first, ...right], focus);
      }
      const before = this.#copy(focus, [...focus.content.slice(0, run), this.#copy(leaf, [], { text: text.slice(0, head.offset) })]);
      const after = this.#copy(focus, [
        this.#copy(leaf, [], { id: this.#state.createNodeId?.(), text: text.slice(head.offset) }), ...focus.content.slice(run + 1),
      ], {
        ...(this.#nodes.textBlock(focus.type)?.exitOnSplit && !text.slice(head.offset) &&
          run + 1 === focus.content.length
          ? this.#nodes.convertTextBlock(focus, this.#nodes.requireDefaultBlockType()) : {}),
        id: this.#state.createNodeId?.(),
      });
      return update([...left, this.#copy(first, [...first.content.slice(0, bodyIndex), before, ...first.content.slice(bodyIndex + 1)]),
        this.#node(ListItemNode.nodeType, [after]), ...right], after);
    }
    if (action === ListAction.Outdent && path.length > 1) {
      const outerPath = path.slice(0, -2);
      const outer = resolveNode(pendingDoc, outerPath)!;
      const rank = path.at(-2)!;
      const owner = outer.content[rank];
      const children = [...owner.content];
      children.splice(path.at(-1)!, 1, ...(left.length ? [this.#copy(group, left)] : []));
      const last = moving.at(-1)!;
      if (right.length) moving[moving.length - 1] = this.#copy(last, [...last.content, this.#list(kind, right)]);
      return this.#replace(outerPath, 1, [this.#copy(outer, [...outer.content.slice(0, rank), this.#copy(owner, children),
        ...moving, ...outer.content.slice(rank + 1)])], focus, offsetInFocus, runIndex);
    }
    if (action === ListAction.Restart && kind !== DocListKind.Ordered) return this.#transaction;
    const parts: Block[] = left.length ? [this.#copy(group, left)] : [];
    if (action === ListAction.Outdent || action === ListAction.Remove) {
      parts.push(...moving.flatMap((child) => child.content));
    } else {
      const next = action === ListAction.Bullet ? DocListKind.Bullet : DocListKind.Ordered;
      if (!left.length && next === kind && action === ListAction.Restart)
        return this.#replace(path, 1, [this.#copy(group, [...group.content], { attrs: { ...group.attrs, start: 1 } })], focus);
      const converted = this.#list(next, action === ListAction.Restart ? [...moving, ...right] : moving);
      if (!left.length) converted.id = group.id;
      parts.push(converted);
    }
    if (right.length && action !== ListAction.Restart) {
      const start = Number(group.attrs[DocListAttribute.Start] ?? 1);
      parts.push(this.#list(kind, right, start + to));
    }
    return this.#replace(path, 1, parts, focus, offsetInFocus, runIndex);
  }
}

/** Builds one reversible tree change for toolbar, keyboard or gesture owners. */
export function listCommand(action: ListAction, boundary?: number, destinationPath?: readonly number[]): DocCommand {
  return (transaction, state) => {
    if (!state.nodes || !state.selectionState) return transaction;
    const selected = state.selectionState.selections;
    if (selected.length !== 1) {
      if (action !== ListAction.Bullet && action !== ListAction.Ordered) return transaction;
      if (!selected.length || !selected.every(isDocTextSelection)) return transaction;
      const indexes = new Set<number>();
      for (const item of selected) {
        if (item.draft || item.anchor.path.length !== 2 || item.head.path.length !== 2) return transaction;
        const from = Math.min(item.anchor.path[0], item.head.path[0]);
        const to = Math.max(item.anchor.path[0], item.head.path[0]);
        for (let row = from; row <= to; row++) indexes.add(row);
      }
      const first = Math.min(...indexes), last = Math.max(...indexes);
      if (last - first + 1 !== indexes.size) return transaction;
      return new ListPlan(transaction, state).wrap(
        action === ListAction.Ordered ? DocListKind.Ordered : DocListKind.Bullet, false, { from: first, to: last + 1 });
    }
    const range = listRange(state.pendingDoc, state.selectionState);
    const plan = new ListPlan(transaction, state);
    if (range) {
      if (boundary !== undefined && destinationPath && !docPathsEqual(range.path, destinationPath))
        return plan.transfer(range, destinationPath, boundary);
      if ((action === ListAction.Bullet || action === ListAction.Ordered) &&
        resolveNode(state.pendingDoc, range.path)?.attrs[DocListAttribute.Kind] === action) return plan.apply(ListAction.Remove, range);
      return plan.apply(action, range, boundary);
    }
    if (action === ListAction.Bullet || action === ListAction.Ordered)
      return plan.wrap(action === ListAction.Ordered ? DocListKind.Ordered : DocListKind.Bullet);
    return transaction;
  };
}

/** Handles only semantic boundaries; ordinary typing remains owned by the shared input command. */
export function listEditRule(intent: DocEditIntent, state: DocCommandContext): DocCommand | undefined {
  const selected = state.selectionState?.selections[0];
  if (intent.kind === 'delete' && selected && isDocBlockSelection(selected) &&
      listRange(state.pendingDoc, state.selectionState)) return listCommand(ListAction.Delete);
  if (intent.kind === 'split' && state.selectionState && !isDocSelectionCaret(state.selectionState) &&
      listRange(state.pendingDoc, state.selectionState))
    return editAfterSelectionDeletion(listCommand(ListAction.Split));
  if (!state.selectionState || !isDocSelectionCaret(state.selectionState)) return;
  const { head } = state.textRange;
  if (intent.kind === 'insert' && (intent.text !== ' ' || head.path.length !== 2 ||
    head.path[1] !== 0 || head.offset < 1 || head.offset > 2)) return;
  if (intent.kind === 'delete' && (intent.direction !== 'backward' || head.offset || head.path.at(-1))) return;
  const block = resolveNode(state.pendingDoc, head.path.slice(0, -1));
  if (!block || !state.nodes?.textBlock(block.type)) return;
  const range = listRange(state.pendingDoc, state.selectionState);
  if (!range) {
    if (intent.kind !== 'insert') return;
    const prefix = resolveTextContent(state.pendingDoc, head.path);
    if (prefix.length !== head.offset || !['-', '*', '1.'].includes(prefix)) return;
    return (transaction) => new ListPlan(transaction, state).wrap(prefix === '1.' ? DocListKind.Ordered : DocListKind.Bullet, true);
  }
  const empty = !block.content.some((child) => Reflect.get(child, 'text'));
  if (intent.kind === 'split') return listCommand(empty ? ListAction.Outdent : ListAction.Split);
  if (intent.kind === 'delete')
    return listCommand(ListAction.Outdent);
  return;
}
