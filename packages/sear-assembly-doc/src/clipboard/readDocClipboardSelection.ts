import {
  cloneDocSelectionState, type DocClipboardFragment, type DocSelectionRegistry, type DocSelectionState,
  type DocNodeRegistry, type RichDocNode,
} from '@searsuite/sear-domain-doc';

/** A detached capture of every selected semantic region. */
export interface DocClipboardSelection {
  readonly fragment: DocClipboardFragment;
  readonly selection: DocSelectionState;
  readonly signature: string;
}

/** Captures mixed and disjoint selections in document order using contributed clipboard projections. */
export function readDocClipboardSelection(
  document: RichDocNode[], selection: DocSelectionState, nodes: DocNodeRegistry, registry: DocSelectionRegistry,
): DocClipboardSelection | null {
  const fragment = registry.capture(selection, { document, nodes });
  return fragment.blocks.length ? { fragment, selection: cloneDocSelectionState(selection), signature: JSON.stringify(fragment.blocks) } : null;
}
