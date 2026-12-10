/** Availability of undo and redo actions for an editor. */
export interface HistoryStatus {
  /** Whether an undo action is available. */
  readonly canUndo: boolean;
  /** Whether a redo action is available. */
  readonly canRedo: boolean;
}
