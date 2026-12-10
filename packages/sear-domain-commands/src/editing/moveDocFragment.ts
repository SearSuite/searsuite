import {
  DocNodeRegistry,
  compareCursor,
  docPathsEqual,
  normalizeSelection,
  resolveNode,
  type DocClipboardFragment,
  type DocCursorPos,
  type DocSelection,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { deleteBackwardCommand, type DocCommand } from '../DocCommand';
import { DocTransaction } from '../DocTransaction';
import { insertDocFragmentCommand } from './insertDocFragment';
import { previewDocSelectionDeletion } from './previewDocSelectionDeletion';

/** Moves a captured text range within one text-block container as a single reversible edit. */
export function moveDocFragmentCommand(
  source: DocSelection,
  fragment: DocClipboardFragment,
  target: DocCursorPos,
): DocCommand {
  return (transaction, state) => {
    const { start, end } = normalizeSelection(source);
    if (compareCursor(start, target) <= 0 && compareCursor(target, end) <= 0) return transaction;
    const parent = start.path.slice(0, -2);
    if (!docPathsEqual(parent, end.path.slice(0, -2)) || !docPathsEqual(parent, target.path.slice(0, -2)))
      return transaction;
    const siblings = (document: RichDocNode[]) => (parent.length ? resolveNode(document, parent)?.content : document);
    const before = siblings(state.pendingDoc);
    if (!before) return transaction;
    const offsetOf = (position: DocCursorPos): number | null => {
      let offset = 0;
      const blockIndex = position.path.at(-2)!;
      for (let block = 0; block <= blockIndex; block++) {
        const node = before[block];
        if (!node || !(state.nodes ?? DocNodeRegistry).isBlockType(node.type)) return null;
        for (let child = 0; child < node.content.length; child++) {
          const leaf = node.content[child];
          if (block === blockIndex && child === position.path.at(-1)) return offset + position.offset;
          if (typeof Reflect.get(leaf, 'text') !== 'string') return null;
          offset += Reflect.get(leaf, 'text').length;
        }
        offset++;
      }
      return null;
    };
    const from = offsetOf(start),
      to = offsetOf(end),
      destination = offsetOf(target);
    if (from === null || to === null || destination === null) return transaction;
    const deletion = deleteBackwardCommand()(new DocTransaction(), { ...state, docSelection: source });
    if (!deletion.steps.some((step) => step.ops.length)) return transaction;
    const preview = previewDocSelectionDeletion(state.pendingDoc, source, deletion);
    const after = siblings(preview.document);
    if (!after) return transaction;
    let remaining = destination > to ? destination - (to - from) : destination;
    let position: DocCursorPos | undefined;
    for (let block = 0; block < after.length && !position; block++) {
      const node = after[block];
      for (let child = 0; child < node.content.length; child++) {
        const leaf = node.content[child],
          text: unknown = Reflect.get(leaf, 'text');
        if (typeof text !== 'string') return transaction;
        if (remaining <= text.length && !state.nodes?.isInlineBreakType(leaf.type)) {
          position = { path: [...parent, block, child], offset: remaining };
          break;
        }
        remaining -= text.length;
      }
      if (!position) remaining--;
    }
    if (!position) return transaction;
    const insertion = insertDocFragmentCommand(fragment)(new DocTransaction(), {
      ...state,
      pendingDoc: preview.document,
      docSelection: { anchor: position, head: position },
    });
    if (!insertion.steps.some((step) => step.ops.length)) return transaction;
    deletion.steps.forEach((step) => transaction.addStep(step));
    insertion.steps.forEach((step) => transaction.addStep(step));
    return transaction;
  };
}
