import { type DocSelectionState, type DocTableSelection, type DocSelectionUpdateMode } from '@searsuite/sear-domain-doc';
import { type DocCommandDefinition, type DocCommandResult } from '@searsuite/sear-assembly-commands';
import { type DocTableCommandSource } from '@searsuite/sear-assembly-doc';
import { type ReadonlyDocNodeSchema, type TableNode } from '@searsuite/sear-domain-doc';

/** Read-only schema shared across the view boundary, including nested rich text. */
export type DocTableViewNode = ReadonlyDocNodeSchema;

/** The complete committed table supplied by Doc to a mounted view. */
export interface DocTableViewSnapshot {
  /** Identifies the source snapshot used by the adapter when requesting a cell edit. */
  readonly revision: number;
  /** Original Doc tree in document order. Merged cells occur once and carry their spans on the anchor. */
  readonly table: DocTableViewNode & { readonly type: typeof TableNode.nodeType };
}

/** Doc-owned, revision-bound mutation endpoint for any registered table command. */
export interface DocTableViewHost {
  readonly tablePath: readonly number[];
  readSelection(): DocSelectionState;
  setSelection(selection: DocSelectionState): void;
  select(selection: DocTableSelection, mode: DocSelectionUpdateMode): void;
  /** Injects the immutable source and rejects requests using a stale revision. */
  runCommand<Input extends DocTableCommandSource, Result extends DocCommandResult>(
    revision: number,
    definition: DocCommandDefinition<Input, Result>,
    input: Omit<Input, keyof DocTableCommandSource>,
  ): Result | undefined;
}
