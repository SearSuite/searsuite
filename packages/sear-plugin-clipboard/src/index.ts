/**
 * Type-neutral Sheet clipboard traversal, serialization, and paste commands.
 *
 * @packageDocumentation
 */

export {
  SHEET_CLIPBOARD_MIME_TYPE,
  SHEET_CLIPBOARD_PAYLOAD_VERSION,
  SheetClipboardCodecSymbol,
  SheetClipboardDataSourceSymbol,
  type SheetClipboardCellPoint,
  type SheetClipboardCodec,
  type SheetClipboardDataSource,
  type SheetClipboardDecodedRow,
  type SheetClipboardDecodedRange,
  type SheetClipboardMergedRange,
  type SheetClipboardMergePlan,
  type SheetClipboardDecodeContext,
  type SheetClipboardPayload,
  type SheetClipboardPort,
  SheetClipboard,
  type SheetClipboardRow,
  type SheetClipboardStructuredPayload,
} from './SheetClipboardContracts';
export { SheetClipboard as AbstractSheetClipboard } from './SheetClipboardContracts';
export { InMemorySheetClipboard } from './InMemorySheetClipboard';
export { SheetClipboardCutSession, type PendingSheetCut } from './SheetClipboardCutSession';
export { SheetClipboardSheetIdentity } from './SheetClipboardSheetIdentity';
export {
  CopyRangeCommand,
  CopyCommand,
  CutRangeCommand,
  CutCommand,
  CancelCutRangeCommand,
  PasteRangeCommand,
  PasteCommand,
  type SheetClipboardCommandResult,
  type SheetClipboardRangeInput,
  type SheetCopyRangeInput,
  type SheetPasteRangeInput,
  type SheetPasteRangeResult,
} from './SheetClipboardCommands';
export { SheetClipboardPlugin } from './sheetPlugin/clipboard/SheetClipboardPlugin';
export { DefaultSheetClipboardCodec } from './DefaultSheetClipboardCodec';
export { SheetPasteMode, SheetClipboardPasteModeSymbol } from './SheetPasteMode';
export { assertClipboardMergedRanges, assertPasteMergeTarget } from './SheetClipboardValidation';
export { sheetClipboardDraftText, encodeSheetClipboardFormats, decodeSheetClipboardFormats } from './SheetClipboardFormats';
export {
  SheetClipboardError,
  SheetClipboardErrorCode,
  type SheetClipboardErrorCode as SheetClipboardErrorCodeType,
} from './SheetClipboardErrors';

export { assertSheetCutAllowed, planSheetCutClearTransactions } from './planSheetCutClearTransactions';

export { planSheetClipboardPaste, sheetClipboardFormatRanges } from './PasteRangeSheetCommand';
