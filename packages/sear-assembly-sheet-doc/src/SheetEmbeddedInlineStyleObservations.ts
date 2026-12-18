import type { InlineStyleState } from '@searsuite/sear-domain-doc';
import { runOutsideCommandExecution } from '@searsuite/sear-assembly-plugin';
import {
  buildInlineTextRangePatchPlan,
  resolveNode,
  type RichDocNode,
  type DocSelection,
  readInlineStyleState, sameInlineStyleState,
  type RichTextInlineStyleRegistry,
} from '@searsuite/sear-domain-doc';
import { type ObservationRegistry, type StateObservationSource } from '@searsuite/sear-foundation-subscription';
import { SheetEmbeddedInlineStyleObservation } from '@searsuite/sear-sheet-editor-contract';

export interface SheetEmbeddedInlineStyleObservationController {
  readonly source: StateObservationSource<InlineStyleState>;
  notify(): void;
}

/** Registers the selection-derived inline-style state with an embedded editor. */
export function registerSheetEmbeddedInlineStyleObservation(
  observations: ObservationRegistry,
  readSession: () => {
    readonly document: readonly RichDocNode[];
    readonly selection: DocSelection;
    readonly typingStyle: Readonly<Record<string, unknown>>;
  } | null,
  inlineStyles: RichTextInlineStyleRegistry,
): SheetEmbeddedInlineStyleObservationController {
  const controller = createSheetEmbeddedInlineStyleObservationSource(readSession, inlineStyles);
  observations.register(SheetEmbeddedInlineStyleObservation, controller.source);
  return controller;
}

function createSheetEmbeddedInlineStyleObservationSource(
  readSession: () => {
    readonly document: readonly RichDocNode[];
    readonly selection: DocSelection;
    readonly typingStyle: Readonly<Record<string, unknown>>;
  } | null,
  inlineStyles: RichTextInlineStyleRegistry,
): SheetEmbeddedInlineStyleObservationController {
  const read = (): InlineStyleState => {
    const session = readSession();
    if (!session) return readInlineStyleState([], inlineStyles);
    const { document: pendingDoc, selection: docSelection } = session;
    const patches = buildInlineTextRangePatchPlan(pendingDoc, docSelection, () => ({}));
    const currentNode = resolveNode([...pendingDoc], docSelection.head.path);
    const caretStyle = currentNode ? inlineStyles.readTextNodeStyle(currentNode) : undefined;
    const styles = patches.length
      ? patches.map((patch) => inlineStyles.readTextNodeStyle(patch.oldNode))
      : [{ ...caretStyle, ...session.typingStyle }];
    return readInlineStyleState(styles, inlineStyles);
  };
  const listeners = new Set<(value: InlineStyleState) => void>();
  const notify = (): void => {
    const next = read();
    runOutsideCommandExecution(() => listeners.forEach((listener) => listener(next)));
  };
  const source: StateObservationSource<InlineStyleState> = {
    getSnapshot: read,
    subscribe(listener) {
      let previous = read();
      const publishIfChanged = (): void => {
        const next = read();
        if (sameInlineStyleState(previous, next)) return;
        previous = next;
        listener(next);
      };
      listeners.add(publishIfChanged);
      return () => {
        listeners.delete(publishIfChanged);
      };
    },
  };
  return { source, notify };
}
