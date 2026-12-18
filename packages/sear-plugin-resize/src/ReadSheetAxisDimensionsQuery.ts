import { defineSheetQuery } from '@searsuite/sear-assembly-commands';
import { type CSRMatrixData } from '@searsuite/sear-foundation-common';
import { type SheetResizeAxis } from './SheetResizeAxis';

/** Detached sparse axis data, including its logical shape and default dimension. */
export interface SheetAxisDimensions extends CSRMatrixData<number> {
  readonly shape: [1, number];
  readonly defaultValue: number;
}

/** Reads the resize owner's committed axis without applying visibility projections. */
export const ReadSheetAxisDimensionsQuery = defineSheetQuery<SheetResizeAxis, SheetAxisDimensions>('sheet.resize.readAxis');
