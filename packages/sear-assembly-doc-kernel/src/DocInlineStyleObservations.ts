import { defineDocQuery, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { DocEditingStatePlugin } from '@searsuite/sear-assembly-doc';
import { buildInlineTextRangePatchPlan, readInlineStyleState, sameInlineStyleState, type InlineStyleState, type RichTextInlineStyleRegistry } from '@searsuite/sear-domain-doc';
import { defineStateObservation, type ObservationRegistry } from '@searsuite/sear-foundation-subscription';

/** Current inline-style availability and activation for the document selection. */
export const DocInlineStyleObservation = defineStateObservation<InlineStyleState>('doc.inlineStyles');

/** Reads the same selection-derived inline-style projection used by observations. */
export const ReadDocInlineStyleQuery = defineDocQuery<void, InlineStyleState>('doc.inlineStyles.read');

/** Registers the selection-derived inline-style state with the editor observation registry. */
export function registerDocInlineStyleObservation(
  observations: ObservationRegistry,
  input: DocEditingStatePlugin,
  inlineStyles: RichTextInlineStyleRegistry,
  queries: DocQueryRegistry,
): void {
  queries.register(ReadDocInlineStyleQuery, () => readDocInlineStyleState(input, inlineStyles));
  observations.register(DocInlineStyleObservation, createDocInlineStyleObservationSource(input, inlineStyles));
}

function createDocInlineStyleObservationSource(
  input: DocEditingStatePlugin,
  inlineStyles: RichTextInlineStyleRegistry,
): {
  getSnapshot(): InlineStyleState;
  subscribe(listener: (value: InlineStyleState) => void): () => void;
} {
  const read = (): InlineStyleState => readDocInlineStyleState(input, inlineStyles);
  return {
    getSnapshot: read,
    subscribe(listener) {
      let previous = read();
      const publishIfChanged = (): void => {
        const next = read();
        if (sameInlineStyleState(previous, next)) return;
        previous = next;
        listener(next);
      };
      const disposeDocument = input.subscribeDocument(publishIfChanged);
      const disposeSelection = input.subscribeSelection(publishIfChanged);
      return () => {
        disposeDocument();
        disposeSelection();
      };
    },
  };
}

function readDocInlineStyleState(
  input: DocEditingStatePlugin,
  inlineStyles: RichTextInlineStyleRegistry,
): InlineStyleState {
  const { pendingDoc, docSelection } = input.session;
  const patches = buildInlineTextRangePatchPlan(pendingDoc, docSelection, () => ({}));
  const insertionNode = input.readInsertionTextNode();
  const styles =
    insertionNode && typeof Reflect.get(insertionNode, 'text') === 'string'
      ? [inlineStyles.readTextNodeStyle(insertionNode)]
      : patches.map((patch) => inlineStyles.readTextNodeStyle(patch.oldNode));
  return readInlineStyleState(styles, inlineStyles);
}
