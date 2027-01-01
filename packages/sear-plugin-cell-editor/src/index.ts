/**
 * Sheet cell-edit sessions, text input, selection, and embedded-editor coordination.
 *
 * @packageDocumentation
 */

export { SheetCellEditorPlugin } from './sheetPlugin/cellEditor/SheetCellEditorPlugin';
export { SetRangeCellTextStyleCommand, type SheetRangeTextStyleInput, type SheetRangeTextStyleResult } from './SheetRangeTextStyleCommand';
export {
  BeginCellEditCommand,
  OpenCellEditorCommand,
  CancelCellEditCommand,
  CommitCellEditCommand,
  InsertCurrentDateTimeCommand,
  HandleDocumentInputCommand,
  ReplaceFormulaReferenceCommand,
  EndFormulaReferencePickCommand,
  UpdateCellEditorDocumentSelectionCommand,
  SetCellInlineStyleCommand,
  AcceptFormulaSuggestionCommand,
  MoveFormulaSuggestionCommand,
  UpdateFormulaAssistAnchorCommand,
  CycleFormulaReferenceCommand,
  RestoreFormulaEditDraftCommand,
  StartFormulaBarEditCommand,
  SetFormulaBarDraftCommand,
  HandleFormulaBarKeyCommand,
  type SheetBeginCellEditInput,
  type SheetOpenCellEditorInput,
  type SheetCancelCellEditInput,
  type SheetCellEditSelectionInput,
  type SheetCommitCellEditInput,
  type SheetDocumentCursorPositionInput,
  type SheetDocumentInputCommandInput,
  type SheetFormulaReferenceReplacementInput,
  type SheetDocumentSelectionCommandInput,
  type SheetInlineStyleCommandInput,
  type SheetFormulaBarKeyInput,
} from './SheetCellEditorCommands';
export { sheetTextNavigation, sheetTextDeletion } from './SheetTextIntent';
export { getCellEditableValue } from './CellEditableValue';
export {
  SheetCellEditorExitReason,
  SheetCellEditorInteractionName,
  SheetCellEditorKind,
  SheetCellEditorPipelineName,
  SheetCellEditorPipelineStepName,
} from './SheetCellEditorPipelineNames';
export {
  FormulaInputAssistObservation,
  type FormulaInputAssistState,
} from './formulaAssist/FormulaInputAssistObservation';
export { FormulaReferencePickService, type FormulaEditDraft } from './formulaAssist/FormulaReferencePick';
export { ReadFormulaEditDraftQuery } from './formulaAssist/ReadFormulaEditDraftQuery';
export { SheetFormulaBarObservation, type SheetFormulaBarState } from './SheetFormulaBarObservation';
export { findTrailingSheetQualifierStart, formatPickedReference } from './formulaAssist/formatPickedReference';
export {
  registerSheetCellEditorInteractionReducers,
  type EditSessionEndedInteractionSignal,
  type EditSessionStartedInteractionSignal,
} from './SheetCellEditorInteractionReducer';

export { IsCellEditingQuery } from './IsCellEditingQuery';
export { ReadSelectedCellEditTextQuery } from './ReadSelectedCellEditTextQuery';

export { CaptureSheetCellEditTextCommand, PublishCellEditDraftCommand, SynchronizeCellEditModelCommand } from './SheetCellEditorCommands';
export * from './SheetCellEditorOptions';
export { type EditorState } from './EditorTypes';

export { canStartFormulaReferencePick, type PickedReferenceKind } from './formulaAssist/formatPickedReference';

export { readCellEditorSheetFields, type CellEditorSheetFields } from './readCellEditorSheetFields';
export { remapFormulaDraftSheets } from './formulaAssist/remapFormulaDraftSheets';
