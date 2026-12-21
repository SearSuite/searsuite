import { defineDocImmutableQuery, defineDocQuery, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { type DocEditingStatePlugin } from '@searsuite/sear-assembly-doc';
import { type DocSelectionState, type RichDocNode } from '@searsuite/sear-domain-doc';
import { type DocDocumentSessionCoordinator } from './DocDocumentSessionCoordinator';
import { type DocDocumentState } from './DocKernelContracts';

/** Reads a detached committed document without native input or layout services. */
export const ReadDocDocumentQuery = defineDocQuery<void, DocDocumentState>('doc.readDocument');
/** Reads plain text from the committed document. */
export const ReadDocTextQuery = defineDocQuery<void, string>('doc.readText');
/** Reads detached document selection coordinates. */
export const ReadDocSelectionQuery = defineDocQuery<void, DocSelectionState>('doc.readSelection');

/** Retainable committed data for incremental presentation and other read-only consumers. */
export interface DocCommittedState {
  readonly document: readonly RichDocNode[];
  readonly selection: DocSelectionState;
}
export const ReadDocCommittedStateQuery = defineDocImmutableQuery<void, DocCommittedState>('doc.readCommittedState');

/** Registers document reads from the committed input owner without exposing that owner. */
export function registerDocStateQueries(
  queries: DocQueryRegistry,
  input: DocEditingStatePlugin,
  document: DocDocumentSessionCoordinator,
): void {
  queries.register(ReadDocDocumentQuery, () => ({ document: document.getDocument() }));
  queries.register(ReadDocCommittedStateQuery, () =>
    Object.freeze({ document: input.session.pendingDoc, selection: input.session.docSelection }),
  );
  queries.register(ReadDocTextQuery, () => document.getText());
  queries.register(ReadDocSelectionQuery, () => input.session.docSelection);
}
