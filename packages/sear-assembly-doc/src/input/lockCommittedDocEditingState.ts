import { RichDocNode } from '@searsuite/sear-domain-doc';
import { SearError } from '@searsuite/sear-foundation-error';
import { detachDocument, registerCommittedDocument, stagedDocument } from './DocDocumentVersion';
import { type DocEditingState } from './DocEditingStatePlugin';

const lockedValues = new WeakSet<object>();
const adoptedValues = new WeakSet<object>();

/** Keeps retained document and selection handles immutable after an editing-state commit. */
export function lockCommittedDocEditingState(state: DocEditingState): void {
  lockValue(state, new WeakSet<object>());
}

/** Materializes committed node data without executable prototypes while reusing unchanged immutable values. */
export function adoptCommittedDocEditingState(state: DocEditingState): DocEditingState {
  lockCommittedDocEditingState(state);
  const result = detachNodeValues(state, new WeakMap<object, unknown>(), new WeakSet<object>());
  registerCommittedDocument(result.pendingDoc);
  return result;
}

function detachNodeValues<T>(value: T, copies: WeakMap<object, unknown>, visiting: WeakSet<object>): T {
  if (value === null || typeof value !== 'object') return value;
  if (adoptedValues.has(value)) return value;
  if (copies.has(value)) return copies.get(value) as T;
  if (visiting.has(value)) throw new SearError('Committed document state cannot contain cycles.');
  const prototype = Object.getPrototypeOf(value);
  const isNode = value instanceof RichDocNode;
  if (!isNode && !Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    throw new SearError('Committed document state requires nodes and plain data.');
  }
  visiting.add(value);

  const draft = stagedDocument(value);
  if (draft) {
    const nodes = detachDocument(draft, (node) => detachNodeValues(node, copies, visiting));
    visiting.delete(value);
    copies.set(value, nodes);
    adoptedValues.add(nodes);
    lockedValues.add(nodes);
    return nodes as T;
  }
  const updates = new Map<PropertyKey, unknown>();
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !('value' in descriptor)) continue;
    const detached = detachNodeValues(descriptor.value, copies, visiting);
    if (detached !== descriptor.value) updates.set(key, detached);
  }
  visiting.delete(value);
  const copy = Array.isArray(value) ? [] : Object.create(isNode ? Object.prototype : prototype);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor) continue;
    Object.defineProperty(copy, key, updates.has(key) ? { ...descriptor, value: updates.get(key) } : descriptor);
  }
  Object.freeze(copy);
  copies.set(value, copy);
  adoptedValues.add(copy);
  lockedValues.add(copy);
  return copy as T;
}

function lockValue(value: unknown, seen: WeakSet<object>): void {
  if (typeof value === 'function') throw new SearError('Committed document state cannot contain functions.');
  if (value === null || typeof value !== 'object' || seen.has(value) || lockedValues.has(value)) return;
  seen.add(value);
  const draft = stagedDocument(value);
  if (draft) {
    for (const rank of draft.changed) lockValue(draft.tree.at(rank)!.value, seen);
    lockedValues.add(value);
    return;
  }
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor) continue;
    if (!('value' in descriptor)) throw new SearError('Committed document state cannot contain accessors.');
    lockValue(descriptor.value, seen);
  }
  Object.freeze(value);
  lockedValues.add(value);
}
