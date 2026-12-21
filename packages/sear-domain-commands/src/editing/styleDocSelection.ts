import {
  DocNodeRegistry,
  isDocTextSelection,
  resolveDocSelectionTextRanges,
  normalizeSelection,
  compareCursor,
  type InlineTextRangeAttrsPatcher,
} from '@searsuite/sear-domain-doc';
import { RichDocOT } from '@searsuite/sear-domain-ot';
import { type DocCommand } from '../DocCommand';
import { DocTransaction } from '../DocTransaction';

/** Applies one inline style to all selected text flows, preserving each independently selected interval. */
export function styleDocSelectionCommand(
  property: string,
  value: unknown | null,
  patcher?: InlineTextRangeAttrsPatcher,
): DocCommand {
  return (transaction, context) => {
    const selection = context.selectionState,
      registry = context.selectionRegistry;
    if (selection?.selections.some((item) => isDocTextSelection(item) && item.draft)) return transaction;
    if (!selection || !registry || (selection.selections.length === 1 && isDocTextSelection(selection.selections[0]))) {
      return transaction.setInlineTextStyle(context.pendingDoc, context.textRange, property, value, patcher);
    }
    const nodes = context.nodes ?? new DocNodeRegistry();
    let document = context.pendingDoc;
    const ranges = [
      ...resolveDocSelectionTextRanges(registry.targets(selection, { document, nodes }), { document, nodes }),
    ].sort((a, b) => compareCursor(normalizeSelection(b).start, normalizeSelection(a).start));
    for (const range of ranges) {
      const local = new DocTransaction().setInlineTextStyle(document, range, property, value, patcher);
      const operations = local.steps.flatMap((step) => step.ops);
      if (operations.length)
        document = RichDocOT.applyCopyOnWrite({ type: 'doc', content: document }, operations, (schema) =>
          nodes.createShallow(schema),
        ).content as typeof document;
      for (const step of local.steps) transaction.addStep(step);
      for (const [key, data] of Object.entries(local.meta)) transaction.setMeta(key, data);
    }
    return transaction;
  };
}
