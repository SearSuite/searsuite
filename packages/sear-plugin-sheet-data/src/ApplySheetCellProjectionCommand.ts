import { defineSheetCommand } from '@searsuite/sear-assembly-commands';
import { type CellMatrixElement } from '@searsuite/sear-domain-cell-types';

/** A cell value supplied by an authoritative external document projection. */
export interface SheetCellProjectionInput {
  readonly row: number;
  readonly column: number;
  readonly value: CellMatrixElement | null;
}

/** Applies an external document's committed cell value through the Sheet data owner. */
export const ApplySheetCellProjectionCommand = defineSheetCommand<SheetCellProjectionInput>('sheet.data.applyCellProjection');
