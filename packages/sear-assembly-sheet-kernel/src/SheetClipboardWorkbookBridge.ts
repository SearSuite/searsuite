import { type SheetClipboardRangeInput, type SheetPasteRangeInput } from '@searsuite/sear-plugin-clipboard';

/** Workbook-owned endpoint for an atomic move between two sheets. */
export interface SheetClipboardWorkbookBridge {
  prepareCut(
    cutId: string,
    sourceId: string,
    range: SheetClipboardRangeInput,
  ): void;
  /** Validates and prepares a target using the mounted Sheet's clipboard command. */
  prepareMove(cutId: string, sourceId: string, targetId: string, input: SheetPasteRangeInput): {
    readonly range: SheetClipboardRangeInput;
    readonly completion: Promise<void>;
  };
}

export const SheetClipboardWorkbookBridgeSymbol = Symbol.for('SheetClipboardWorkbookBridge');
