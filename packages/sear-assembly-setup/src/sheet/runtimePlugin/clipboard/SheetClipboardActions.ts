import { type SheetCommandBus, type SheetQueryRegistry } from '@searsuite/sear-assembly-commands';
import { TextInputKind } from '@searsuite/sear-domain-commands';
import { HandleDocumentInputCommand, IsCellEditingQuery, CaptureSheetCellEditTextCommand, type SheetDocumentInputCommandInput } from '@searsuite/sear-plugin-cell-editor';
import { sheetClipboardDraftText, CancelCutRangeCommand, CopyRangeCommand, CutRangeCommand, PasteRangeCommand, SheetPasteMode, type SheetClipboardPayload } from '@searsuite/sear-plugin-clipboard';
import { SelectRangeCommand } from '@searsuite/sear-plugin-selection';

/** The shared command actions for a Sheet clipboard, independent of the host transport. */
export function createSheetClipboardActions(
  commands: SheetCommandBus,
  queries: SheetQueryRegistry,
  input: (event: SheetDocumentInputCommandInput) => void = (event) => { commands.run(HandleDocumentInputCommand, event); },
  isActive: () => boolean = () => true,
) {
  function selectedText() {
    return commands.has(CaptureSheetCellEditTextCommand) ? commands.run(CaptureSheetCellEditTextCommand, undefined).text : null;
  }
  function isEditing() {
    return queries.has(IsCellEditingQuery) && queries.run(IsCellEditingQuery, undefined);
  }
  function capture(cut: boolean): { payload: SheetClipboardPayload; commit?(): void; cancel?(): void } | null {
    const text = selectedText();
    if (text !== null) {
      if (!text) return null;
      return {
        payload: { plainText: text },
        ...(cut ? { commit: () => { if (isActive() && selectedText() === text) input({ kind: 'delete' }); } } : {}),
      };
    }
    const command = cut ? CutRangeCommand : CopyRangeCommand;
    if (!commands.has(command)) return null;
    const { payload, success } = commands.run(command, undefined);
    if (!success) return null;
    const cutId = payload.structured?.cutId;
    return {
      payload,
      ...(cutId ? { cancel: () => { if (isActive()) commands.run(CancelCutRangeCommand, { cutId }); } } : {}),
    };
  }
  function paste(
    payload: SheetClipboardPayload,
    mode: SheetPasteMode = SheetPasteMode.All,
    isCurrent: () => boolean = isActive,
  ): void | Promise<void> {
    if (isEditing()) {
      if (payload.plainText) input({ kind: TextInputKind.Text, text: sheetClipboardDraftText(payload) });
      return;
    }
    if (!commands.has(PasteRangeCommand)) return;
    const result = commands.run(PasteRangeCommand, { payload, mode });
    const select = () => {
      if (isActive() && isCurrent() && result.success && !result.workbookMove) {
        commands.run(SelectRangeCommand, { anchor: [...result.range.start], focus: [...result.range.end] });
      }
    };
    if (result.completion) return result.completion.then(select);
    select();
  }
  return { capture, paste, isEditing };
}
