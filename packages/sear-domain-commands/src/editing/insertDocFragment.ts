import {
  DocNodeRegistry,
  isCollapsed,
  resolveNode,
  resolveTextContent,
  type DocClipboardFragment,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { type NodeSchema } from '@searsuite/sear-domain-ot';
import { deleteBackwardCommand, type DocCommand } from '../DocCommand';
import { DocTransaction } from '../DocTransaction';
import { cloneDocNodeWithFreshIds } from './cloneDocNodeWithFreshIds';
import { insertDocStructuredFragment } from './insertDocStructuredFragment';
import { previewDocSelectionDeletion } from './previewDocSelectionDeletion';

/** Inserts portable text blocks with one reversible OT plan, retaining destination suffix data. */
export function insertDocFragmentCommand(fragment: DocClipboardFragment): DocCommand {
  return function applyDocFragment(transaction, state) {
    if (!fragment.blocks.length) return transaction;
    let document = state.pendingDoc,
      position = state.textRange.head;
    let deletion: DocTransaction | undefined;
    if (!isCollapsed(state.textRange)) {
      deletion = deleteBackwardCommand()(new DocTransaction(), state);
      if (!deletion.steps.some((step) => step.ops.length)) return transaction;
      const preview = previewDocSelectionDeletion(document, state.textRange, deletion);
      document = preview.document;
      position = preview.selection.head;
    }
    const nodeRegistry = state.nodes ?? new DocNodeRegistry();
    const structured = (block: DocClipboardFragment['blocks'][number]) =>
      (!block.content?.length && !nodeRegistry.textBlock(block.type)) ||
      block.content?.some((node) => !nodeRegistry.isTextType(node.type));
    const closed = fragment.boundary === 'blocks';
    const open = fragment.boundary === 'text' && !structured(fragment.blocks[0]) && !structured(fragment.blocks.at(-1)!);
    if (closed || (!open && fragment.blocks.some(structured))) {
      deletion?.steps.forEach((step) => transaction.addStep(step));
      return insertDocStructuredFragment(transaction, { ...state, pendingDoc: document }, fragment, position);
    }
    const blockPath = position.path.slice(0, -1);
    const block = resolveNode(document, blockPath),
      text = resolveNode(document, position.path);
    const registry = nodeRegistry;
    if (!block || !text || !registry.isBlockType(block.type) || !registry.isTextType(text.type)) return transaction;
    const textIndex = position.path.at(-1)!;
    const suffix = resolveTextContent(document, position.path).slice(position.offset);
    const following = block.content.slice(textIndex + 1);
    const insertionAttrs = transaction.getMeta<Record<string, unknown>>('doc.currentTypingAttrs') ?? text.attrs;
    const blocks = fragment.blocks.map((entry) => {
      const source = cloneDocNodeWithFreshIds(entry, state.createNodeId);
      if (structured(source)) return { ...source, content: source.content ?? [] };
      return {
      ...source,
      attrs: { ...(state.nodes?.convertTextBlock(block, source.type) ?? block).attrs, ...source.attrs },
      content: (source.content?.length ? source.content : [{ type: registry.requireDefaultTextType(), text: '' }]).map(
        (node) => ({ ...node, attrs: node.attrs ?? insertionAttrs } as NodeSchema),
      ),
      };
    });
    deletion?.steps.forEach((step) => transaction.addStep(step));
    const sourceAttrs = fragment.blocks[0].attrs;
    const empty = block.content.every(node => registry.isTextType(node.type) && Reflect.get(node, 'text') === '');
    const first = blocks[0];
    // An inline insertion (including a soft break) keeps its destination's semantic type.
    const adopt = empty && state.nodes?.textBlock(first.type) && first.type !== block.type &&
      first.type !== registry.requireDefaultBlockType();
    if (adopt) {
      transaction.replaceNode(blockPath, block, { ...block, type: first.type, attrs: first.attrs ?? {}, content: first.content });
    } else if (empty && sourceAttrs && block.type === first.type) {
      for (const key of new Set([...Object.keys(block.attrs ?? {}), ...Object.keys(sourceAttrs)])) {
        if (key === 'id') continue;
        const previous = block.attrs?.[key], next = sourceAttrs[key];
        if (previous !== next) transaction.updateAttrs(blockPath, key, next, previous);
      }
    }
    if (suffix) transaction.deleteText(position.path, position.offset, suffix);
    for (let index = following.length - 1; index >= 0; index--)
      transaction.deleteNode([...blockPath, textIndex + 1 + index], following[index]);
    if (!adopt) first.content.forEach((node, index) => transaction.insertNode([...blockPath, textIndex + 1 + index], node));
    const tail: NodeSchema[] = [
      ...(suffix ? [{ ...text, id: state.createNodeId?.(), text: suffix } as NodeSchema] : []),
      ...following,
    ];
    let cursorPath: number[], cursorOffset: number;
    if (blocks.length === 1) {
      tail.forEach((node, index) =>
        transaction.insertNode([...blockPath, textIndex + 1 + first.content.length + index], node),
      );
      cursorPath = [...blockPath, (adopt ? -1 : textIndex) + first.content.length];
      const last = first.content.at(-1)!;
      cursorOffset = 'text' in last ? last.text?.length ?? 0 : 0;
    } else {
      const parent = blockPath.slice(0, -1),
        blockIndex = blockPath.at(-1)!;
      for (let index = 1; index < blocks.length; index++) {
        const value = blocks[index];
        transaction.insertNode([...parent, blockIndex + index], {
          ...value,
          content: [...value.content, ...(index === blocks.length - 1 ? tail : [])],
        } as NodeSchema);
      }
      const lastBlock = blocks.at(-1)!;
      cursorPath = [...parent, blockIndex + blocks.length - 1, lastBlock.content.length - 1];
      const last = lastBlock.content.at(-1)!;
      cursorOffset = 'text' in last ? last.text?.length ?? 0 : 0;
    }
    const cursor = { path: cursorPath, offset: cursorOffset };
    transaction.setTextSelection({ anchor: cursor, head: cursor });
    return transaction;
  };
}
