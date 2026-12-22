import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type DocSelectionState, type DocTableSelection, type DocSelectionUpdateMode } from '@searsuite/sear-domain-doc';
import { type DocCommandDefinition, type DocCommandResult } from '@searsuite/sear-assembly-commands';
import { type DocTableCommandSource } from '@searsuite/sear-assembly-doc';
import { type ReadonlyDocNodeSchema, type TableNode } from '@searsuite/sear-domain-doc';

/** Read-only schema shared across the view boundary, including nested rich text. */
export type DocTableViewNode = ReadonlyDocNodeSchema;

/** The complete table supplied by Doc to a mounted presentation. */
export interface DocTableViewSnapshot {
  /** Identifies the source snapshot used by the adapter when requesting a cell edit. */
  readonly revision: number;
  /** Displayed Doc tree in document order. Merged cells occur once and carry their spans on the anchor. */
  readonly table: DocTableViewNode & { readonly type: typeof TableNode.nodeType };
  /** Present only for a detached presentation preview, with the original committed source. */
  readonly previewSource?: DocTableViewNode;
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

/** A renderer's measured logical axis, with boundaries from zero to its full count. */
export interface DocTableGridAxisGeometry {
  readonly count: number;
  readonly defaultSize: number;
  boundary(count: number): number;
}

/** Renderer-owned table geometry in block-local world coordinates. */
export interface DocTableGridGeometry {
  readonly body: PositionRectProps;
  /** Intrinsic visible block height, including any horizontal scrollbar. */
  readonly blockHeight: number;
  readonly rowHandleX: number;
  readonly columnHandleY: number;
  readonly offsetX: number;
  readonly rows: DocTableGridAxisGeometry;
  readonly columns: DocTableGridAxisGeometry;
}
