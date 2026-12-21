import { defineDocCommand } from '@searsuite/sear-assembly-commands';
import {
  type DocDeleteIntent,
  type DocNavigationIntent,
  type DocNavigationGranularity,
} from '@searsuite/sear-domain-commands';
import { type DocSelectionState, type BaseDocSelection, type DocSelectionPoint, type DocSelectionUpdateMode, type DocCursorPos, type RichDocNode } from '@searsuite/sear-domain-doc';

/** Input accepted by LoadDocumentCommand. */
export interface LoadDocumentInput {
  /** Rich-document content to load into the document editor. */
  readonly document: RichDocNode[];
}

/** Input accepted by InsertDocTextCommand. */
export interface InsertDocTextInput {
  /** Text to insert at the current document selection. */
  readonly text: string;
}

/** Input accepted by MoveDocCursorCommand. */
export interface MoveDocCursorInput extends DocNavigationIntent {}

/** Input accepted by SetDocSelectionCommand. */
export interface SetDocSelectionInput {
  /** Selection to make active in the document editor. */
  readonly selection: DocSelectionState;
}

/** Input accepted by SetDocCompositionCommand. */
export interface SetDocCompositionInput {
  /** Current composing text emitted by the host input method. */
  readonly text: string;
  /** Caret offset inside the composing text. */
  readonly caretOffset: number;
}

/** Replaces the active document content. */
export const LoadDocumentCommand = defineDocCommand<LoadDocumentInput>('doc.loadDocument');
/** Inserts text at the current document selection. */
export const InsertDocTextCommand = defineDocCommand<InsertDocTextInput>('doc.insertText');
/** Deletes content in a semantic direction and granularity. */
export const DeleteDocContentCommand = defineDocCommand<DocDeleteIntent>('doc.deleteContent');
/** Deletes content before the current document selection. */
export const DeleteDocBackwardCommand = defineDocCommand<void>('doc.deleteBackward');
/** Splits the current paragraph at the current document selection. */
export const SplitDocParagraphCommand = defineDocCommand<void>('doc.splitParagraph');
/** Moves the current document cursor. */
export const MoveDocCursorCommand = defineDocCommand<MoveDocCursorInput>('doc.moveCursor');
/** Selects all document content. */
export const SelectAllDocCommand = defineDocCommand<void>('doc.selectAll');
/** Selects a complete word or paragraph at a hit-tested logical position. */
export const SelectDocTextUnitCommand = defineDocCommand<{
  readonly position: DocCursorPos;
  readonly granularity: typeof DocNavigationGranularity.Word | typeof DocNavigationGranularity.Paragraph;
}>('doc.selection.selectTextUnit');
/** Sets the active document selection without changing content. */
export const SetDocSelectionCommand = defineDocCommand<SetDocSelectionInput>('doc.setSelection');
/** Sets the active IME composition preview text. */
export const SetDocCompositionCommand = defineDocCommand<SetDocCompositionInput>('doc.composition.set');
/** Clears the active IME composition preview text. */
export const ClearDocCompositionCommand = defineDocCommand<void>('doc.composition.clear');

/** Changes a logical selection gesture using editor-owned selection contributions. */
export const UpdateDocSelectionGestureCommand = defineDocCommand<{
  readonly anchor: DocSelectionPoint;
  readonly head: DocSelectionPoint;
  readonly mode: DocSelectionUpdateMode;
}>('doc.selection.updateGesture');

/** Adds contributed selection fragments under a new group. */
export const AddDocSelectionCommand = defineDocCommand<{
  readonly selections: readonly BaseDocSelection[];
  readonly anchor: DocSelectionPoint;
  readonly head: DocSelectionPoint;
}>('doc.selection.add');

/** Removes all fragments belonging to a selection group. */
export const RemoveDocSelectionCommand = defineDocCommand<{ readonly groupId: string }>('doc.selection.remove');

/** Toggles the contributed selection group at the supplied logical position. */
export const ToggleDocSelectionCommand = defineDocCommand<{
  readonly selections: readonly BaseDocSelection[];
  readonly anchor: DocSelectionPoint;
  readonly head: DocSelectionPoint;
}>('doc.selection.toggle');

/** Extends the primary group from its retained logical anchor. */
export const ExtendDocSelectionCommand = defineDocCommand<{ readonly head: DocSelectionPoint }>('doc.selection.extend');

/** Clears all ranges and their active point. */
export const ClearDocSelectionCommand = defineDocCommand<void>('doc.selection.clear');

/** Selects contributed fragments such as a complete table row or column. */
export const SelectDocSelectionGroupCommand = defineDocCommand<{
  readonly selections: readonly BaseDocSelection[];
  readonly anchor: DocSelectionPoint;
  readonly head: DocSelectionPoint;
  readonly mode: DocSelectionUpdateMode;
}>('doc.selection.selectGroup');
