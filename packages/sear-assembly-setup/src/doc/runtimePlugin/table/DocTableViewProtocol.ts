import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type DocSelectionState, type DocTableSelection, type DocSelectionUpdateMode } from '@searsuite/sear-domain-doc';
import { type DocCommandDefinition, type DocCommandResult, type PublicCommandResult } from '@searsuite/sear-assembly-commands';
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
  /** Path to the committed source table in the owning document. */
  readonly tablePath: readonly number[];
  /** Reads the current editor-owned logical selection. */
  readSelection(): DocSelectionState;
  /** Publishes a complete logical selection into the owning Doc. */
  setSelection(selection: DocSelectionState): void;
  /** Publishes a table selection using the specified update mode. */
  select(selection: DocTableSelection, mode: DocSelectionUpdateMode): void;
  /** Injects the immutable source and rejects requests using a stale revision. */
  runCommand<Input extends DocTableCommandSource, Result extends DocCommandResult>(
    revision: number,
    definition: DocCommandDefinition<Input, Result>,
    input: Omit<Input, keyof DocTableCommandSource>,
  ): PublicCommandResult<Result> | undefined;
}

/** A renderer's measured logical axis, with boundaries from zero to its full count. */
export interface DocTableGridAxisGeometry {
  /** Number of logical positions along this measured axis. */
  readonly count: number;
  /** Default logical size for a newly inserted axis position. */
  readonly defaultSize: number;
  /** Returns the measured offset after the given number of positions. */
  boundary(count: number): number;
}

/** Renderer-owned table geometry in block-local world coordinates. */
export interface DocTableGridGeometry {
  /** Visible grid body bounds within the table block. */
  readonly body: PositionRectProps;
  /** Visible row header rectangle in the same coordinate space as the body. */
  readonly rowHeader: PositionRectProps;
  /** Visible column header rectangle in the same coordinate space as the body. */
  readonly columnHeader: PositionRectProps;
  /** Intrinsic visible block height, including any horizontal scrollbar. */
  readonly blockHeight: number;
  /** Horizontal center of the row-axis resize handle. */
  readonly rowHandleX: number;
  /** Vertical center of the column-axis resize handle. */
  readonly columnHandleY: number;
  /** Current horizontal scroll offset in logical world units. */
  readonly offsetX: number;
  /** Measured logical row geometry. */
  readonly rows: DocTableGridAxisGeometry;
  /** Measured logical column geometry. */
  readonly columns: DocTableGridAxisGeometry;
}
