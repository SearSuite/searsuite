import { defineSheetReaderQuery } from '@searsuite/sear-assembly-commands';
import { type SheetCellTextStyle } from '@searsuite/sear-domain-cell-types';

/** Read-only typography overrides owned by the active Sheet. */
export interface SheetCellTextStyleReader {
  readonly shape: readonly [number, number];
  getItem(row: number, column: number): Readonly<SheetCellTextStyle> | null;
}

/** Reads persisted typography independently of cell content or conditional styles. */
export const ReadSheetCellTextStyleQuery = defineSheetReaderQuery<void, SheetCellTextStyleReader>('sheet.cellTextStyle.read');
