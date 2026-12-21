import { RichDocOTOperation } from '@searsuite/sear-domain-ot';
import { DocTextRange, DocSelectionState, RichDocNode, DocCursorPos } from '@searsuite/sear-domain-doc';

/** One atomic document transaction step with its selection mapping logic. */
export interface DocStep {
  /** Rich-document OT operations produced by this step. */
  ops: RichDocOTOperation[];
  /**
   * Maps an existing selection through the step.
   * @param sel - Selection before this step.
   * @param newDoc - Document state after this step.
   * @returns Selection rebased onto newDoc.
   */
  mapTextRange(sel: DocTextRange, newDoc: RichDocNode[]): DocTextRange;
  /** Maps a raw text endpoint, reporting when its source leaf was removed. */
  readonly mapTextPosition?: (position: DocCursorPos, newDoc: RichDocNode[]) => DocCursorPos | undefined;
  /** The text mapper also owns structural path changes for a specialized text rewrite. */
  readonly mapsTextPaths?: boolean;
  /** A command may replace the complete selection after this step. */
  readonly selection?: DocSelectionState;
}
