import { defineSheetCommand } from '@searsuite/sear-assembly-commands';
import { type CellMatrixElement } from '@searsuite/sear-domain-cell-types';

/** A cell value supplied by an authoritative external document projection. */
export interface SheetCellProjectionInput {
  readonly row: number;
  readonly column: number;
  readonly value: CellMatrixElement | null;
}

/** Applies an external document's committed cell values in one Sheet transaction. */
export const ApplySheetCellProjectionsCommand = defineSheetCommand<readonly SheetCellProjectionInput[]>('sheet.data.applyCellProjections');
