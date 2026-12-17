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

/** An edit to one existing cell of the table bound to the view session. */
export interface DocTableViewCellEdit {
  /** Revision of the snapshot used to address the cell. */
  readonly revision: number;
  /** Zero-based index of the anchor row among the source table's children. */
  readonly row: number;
  /** Zero-based index of the anchor cell among that row's children, regardless of visual placement. */
  readonly column: number;
  /** Replacement Doc blocks for the cell, in document order. */
  readonly content: readonly DocTableViewNode[];
}

/** Doc-owned mutation endpoint bound to one mounted table. */
export interface DocTableViewHost {
  /** Requests a Doc command. Returns false for an edit that cannot be applied, including a stale revision. */
  requestCellEdit(edit: DocTableViewCellEdit): boolean;
}
