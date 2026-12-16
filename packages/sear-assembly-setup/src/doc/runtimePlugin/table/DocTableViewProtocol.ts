import { type Schema, type TableNode } from '@searsuite/sear-domain-doc';

/** Read-only schema shared across the view boundary, including nested rich text. */
export type DocTableViewNode = Readonly<Omit<Schema, 'attrs' | 'content'>> & {
  readonly attrs?: Readonly<Record<string, unknown>>;
  readonly content?: readonly DocTableViewNode[];
};

/** The complete committed table supplied by Doc to a mounted view. */
export interface DocTableViewSnapshot {
  /** Increases when Doc replaces the snapshot for this session, including on undo and redo. */
  readonly revision: number;
  /** Original Doc table tree, with rows, cells and rich content in document order. */
  readonly table: DocTableViewNode & { readonly type: typeof TableNode.nodeType };
}

/** An edit to one existing cell of the table bound to the view session. */
export interface DocTableViewCellEdit {
  /** Revision of the snapshot used to address the cell. */
  readonly revision: number;
  /** Zero-based row in the source table. */
  readonly row: number;
  /** Zero-based column in the source row. */
  readonly column: number;
  /** Replacement Doc blocks for the cell, in document order. */
  readonly content: readonly DocTableViewNode[];
}

/** Doc-owned mutation endpoint bound to one mounted table. */
export interface DocTableViewHost {
  /** Requests a Doc command. Returns false for an edit that cannot be applied, including a stale revision. */
  requestCellEdit(edit: DocTableViewCellEdit): boolean;
}

/** Per-table presentation session owned by an adapter. */
export interface DocTableViewSession {
  /** Receives the new committed source after an edit or another document change. */
  update(snapshot: DocTableViewSnapshot): void;
  /** Releases view-owned resources when the table leaves the host. */
  dispose(): void;
}

/** Connects one complete Doc table to a view that owns its presentation representation. */
export interface DocTableViewAdapter {
  /** Mounts a session with its initial snapshot and table-scoped edit endpoint. */
  mount(snapshot: DocTableViewSnapshot, host: DocTableViewHost): DocTableViewSession;
}
