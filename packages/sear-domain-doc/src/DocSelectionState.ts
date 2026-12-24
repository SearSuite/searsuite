import { type DocCursorPos, type DocTextRange, compareCursor } from './DocTextRange';

/** Built-in selection kinds. Other plugins can register their own typed definitions. */
export enum DocSelectionType {
  Text = 'text',
  Block = 'block',
  Table = 'table',
}

/** Logical positions used to extend a group across document containers. */
export enum DocSelectionPointType {
  Text = 'text',
  Boundary = 'boundary',
  Cell = 'cell',
}

/** Text in a live cell draft uses the draft tree's paths while retaining its committed cell address. */
export interface DocCellDraftSelectionScope {
  readonly tablePath: readonly number[];
  readonly cellPath: readonly number[];
  readonly row: number;
  readonly column: number;
  readonly sessionId: string;
}

/** Text position in the owning document tree. */
export interface DocTextSelectionPoint extends DocCursorPos {
  readonly type: DocSelectionPointType.Text;
  readonly draft?: DocCellDraftSelectionScope;
}

/** Position between siblings in a container, including the implicit document root. */
export interface DocBoundarySelectionPoint {
  readonly type: DocSelectionPointType.Boundary;
  readonly path: readonly number[];
  readonly offset: number;
}

/** Logical cell position in a Doc table. */
export interface DocCellPosition {
  readonly row: number;
  readonly column: number;
}

/** Grid position in the owning document tree. */
export interface DocCellSelectionPoint extends DocCellPosition {
  readonly type: DocSelectionPointType.Cell;
  readonly tablePath: readonly number[];
  readonly mode?: DocTableSelectionMode;
}

export type DocSelectionPoint = DocTextSelectionPoint | DocBoundarySelectionPoint | DocCellSelectionPoint;

/** Serializable identity shared by every selection contribution. */
export interface BaseDocSelection<T extends string = string> {
  readonly id: string;
  readonly type: T;
  readonly groupId: string;
}

/** A directed range within editable text. */
export interface DocTextSelection extends BaseDocSelection<DocSelectionType.Text>, DocTextRange {
  readonly draft?: DocCellDraftSelectionScope;
}

/** A half-open interval of complete sibling nodes. */
export interface DocBlockSelection extends BaseDocSelection<DocSelectionType.Block> {
  readonly parentPath: readonly number[];
  readonly from: number;
  readonly to: number;
}

/** Extent semantics retained when table structure changes. */
export enum DocTableSelectionMode {
  Cells = 'cells',
  Rows = 'rows',
  Columns = 'columns',
  All = 'all',
}

/** A directed logical rectangle, including structural row and column selections. */
export interface DocTableSelection extends BaseDocSelection<DocSelectionType.Table> {
  readonly tablePath: readonly number[];
  readonly mode: DocTableSelectionMode;
  readonly anchor: DocCellPosition;
  readonly head: DocCellPosition;
  /** Active cell when keyboard traversal retains a selected range. */
  readonly activeCell?: DocCellPosition;
}

/** Logical focus and extension anchor for the current selection group. */
export interface DocSelectionPrimary {
  readonly selectionId: string;
  readonly anchor: DocSelectionPoint;
  readonly head: DocSelectionPoint;
}

/** Complete editor-local selection state. */
export interface DocSelectionState {
  readonly selections: readonly BaseDocSelection[];
  readonly primary: DocSelectionPrimary | null;
}

/** Identifies the text selection contribution. */
export function isDocTextSelection(selection: BaseDocSelection): selection is DocTextSelection {
  return selection.type === DocSelectionType.Text;
}

/** Identifies the block selection contribution. */
export function isDocBlockSelection(selection: BaseDocSelection): selection is DocBlockSelection {
  return selection.type === DocSelectionType.Block;
}

/** Identifies the shared table selection contribution. */
export function isDocTableSelection(selection: BaseDocSelection): selection is DocTableSelection {
  return selection.type === DocSelectionType.Table;
}

/** Constructs a directed text selection point. */
export function docTextPoint(position: DocCursorPos, draft?: DocCellDraftSelectionScope): DocTextSelectionPoint {
  return { ...position, type: DocSelectionPointType.Text, ...(draft ? { draft } : {}) };
}

/** Creates the initial single-text selection through the same collection protocol. */
export function createDocTextSelectionState(
  range: DocTextRange,
  draft?: DocCellDraftSelectionScope,
): DocSelectionState {
  const selection: DocTextSelection = {
    ...(draft ? { draft } : {}),
    id: 'text:0',
    groupId: 'group:0',
    type: DocSelectionType.Text,
    ...range,
  };
  return {
    selections: [selection],
    primary: {
      selectionId: selection.id,
      anchor: docTextPoint(range.anchor, draft),
      head: docTextPoint(range.head, draft),
    },
  };
}

/** An empty selection has no active input target. */
export function emptyDocSelectionState(): DocSelectionState {
  return { selections: [], primary: null };
}

/** Reads the primary selection without projecting or allocating another state. */
export function getPrimaryDocSelection(state: DocSelectionState): BaseDocSelection | undefined {
  return state.selections.find((selection) => selection.id === state.primary?.selectionId);
}

/** A text editor can consume the text contribution of the active group directly. */
export function getPrimaryDocTextRange(state: DocSelectionState): DocTextRange | undefined {
  const selection = getPrimaryDocSelection(state);
  return selection && isDocTextSelection(selection) && !selection.draft
    ? { anchor: selection.anchor, head: selection.head }
    : undefined;
}

/** Tests whether the only selection is a collapsed text caret. */
export function isDocSelectionCaret(state: DocSelectionState): boolean {
  if (state.selections.length !== 1) return false;
  const range = getPrimaryDocTextRange(state);
  return !!range && compareCursor(range.anchor, range.head) === 0;
}

/** Detaches selection snapshots, retaining only serializable data. */
export function cloneDocSelectionState(state: DocSelectionState): DocSelectionState {
  return JSON.parse(JSON.stringify(state)) as DocSelectionState;
}

/** Compares detached selection snapshots by value. */
export function equalDocSelectionState(left: DocSelectionState, right: DocSelectionState): boolean {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

/** Gets a fresh group identity without sharing any global editor state. */
export function nextDocSelectionGroup(state: DocSelectionState): string {
  const groups = new Set(state.selections.map(({ groupId }) => groupId));
  let index = 0;
  while (groups.has(`group:${index}`)) index++;
  return `group:${index}`;
}

/** Converts a live draft focus into its durable logical cell address for session and history snapshots. */
export function captureDocSelectionState(state: DocSelectionState): DocSelectionState {
  const selections = state.selections.map((selection): BaseDocSelection => {
    if (!isDocTextSelection(selection) || !selection.draft) return selection;
    const { row, column, tablePath } = selection.draft;
    const point = { row, column };
    return {
      id: selection.id,
      groupId: selection.groupId,
      type: DocSelectionType.Table,
      tablePath,
      mode: DocTableSelectionMode.Cells,
      anchor: point,
      head: point,
    } as DocTableSelection;
  });
  const primary = getPrimaryDocSelection(state);
  if (primary && isDocTextSelection(primary) && primary.draft) {
    const { row, column, tablePath } = primary.draft;
    const point: DocCellSelectionPoint = { type: DocSelectionPointType.Cell, tablePath, row, column };
    return cloneDocSelectionState({ selections, primary: { selectionId: primary.id, anchor: point, head: point } });
  }
  return cloneDocSelectionState({ selections, primary: state.primary });
}
