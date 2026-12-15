import {
  defineSheetCommand,
  defineSheetQuery,
  forEachSheetCommandCell,
  normalizeSheetCommandRange,
  planSheetRangeCellUpdates,
  type SheetRangeInput,
} from '@searsuite/sear-assembly-commands';
import { type CSRMatrix } from '@searsuite/sear-domain-matrix';
import { createUpdateCellOTOperation, type UpdateCellOTOperation } from '@searsuite/sear-domain-ot';
import { SearError } from '@searsuite/sear-foundation-error';

/** Per-cell format settings used when worksheet protection is enabled. */
export interface SheetCellProtection {
  readonly locked: boolean;
  readonly hidden: boolean;
}

export interface SheetSetRangeCellProtectionInput {
  readonly ranges: readonly SheetRangeInput[];
  readonly protection: Partial<SheetCellProtection>;
}

/** Updates only the specified protection settings in one undoable format edit. */
export const SetRangeCellProtectionCommand =
  defineSheetCommand<SheetSetRangeCellProtectionInput>('range.setCellProtection');

/** A null setting means that the selection contains both values for that setting. */
export interface SheetCellProtectionSelection {
  readonly locked: boolean | null;
  readonly hidden: boolean | null;
}

export const ReadRangeCellProtectionQuery = defineSheetQuery<readonly SheetRangeInput[], SheetCellProtectionSelection>(
  'range.readCellProtection',
);

const DefaultProtection: SheetCellProtection = { locked: true, hidden: false };

function protectionDimensions(matrix: CSRMatrix<SheetCellProtection | null>) {
  return { getRowCount: () => matrix.shape[0], getColumnCount: () => matrix.shape[1] };
}

export function readProtectionSelection(
  ranges: readonly SheetRangeInput[],
  matrix: CSRMatrix<SheetCellProtection | null>,
): SheetCellProtectionSelection {
  const dimensions = protectionDimensions(matrix);
  let total = 0;
  let unlocked = 0;
  let hidden = 0;
  for (const input of ranges) {
    const { start, end } = normalizeSheetCommandRange(input, dimensions);
    total += (end[0] - start[0] + 1) * (end[1] - start[1] + 1);
    matrix.forEachStoredInRange(start[0], start[1], end[0], end[1], (cell) => {
      if (cell?.locked === false) unlocked++;
      if (cell?.hidden === true) hidden++;
    });
  }
  return {
    locked: unlocked === 0 ? true : unlocked === total ? false : null,
    hidden: hidden === 0 ? false : hidden === total ? true : null,
  };
}

export function planCellProtectionOperations(
  input: SheetSetRangeCellProtectionInput,
  matrix: CSRMatrix<SheetCellProtection | null>,
) {
  const patch = input?.protection;
  if (!patch || (patch.locked === undefined && patch.hidden === undefined)
    || (patch.locked !== undefined && typeof patch.locked !== 'boolean')
    || (patch.hidden !== undefined && typeof patch.hidden !== 'boolean')) {
    throw new SearError('Provide a boolean Locked or Hidden setting.');
  }
  const dimensions = protectionDimensions(matrix);
  return planSheetRangeCellUpdates(input.ranges, (row, col) => matrix.getItem(row, col), (entry, read) => {
    const operations: UpdateCellOTOperation<SheetCellProtection>[] = [];
    const range = normalizeSheetCommandRange(entry, dimensions);
    const update = (row: number, col: number): void => {
      const previous = read(row, col);
      const locked = patch.locked ?? previous?.locked ?? DefaultProtection.locked;
      const hidden = patch.hidden ?? previous?.hidden ?? DefaultProtection.hidden;
      if (locked === (previous?.locked ?? DefaultProtection.locked)
        && hidden === (previous?.hidden ?? DefaultProtection.hidden)) return;
      const value = locked === DefaultProtection.locked && hidden === DefaultProtection.hidden ? null : { locked, hidden };
      operations.push(createUpdateCellOTOperation([row, col], value, previous));
    };
    if (patch.locked !== false && patch.hidden !== true) {
      matrix.forEachStoredInRange(range.start[0], range.start[1], range.end[0], range.end[1], (_cell, row, col) => {
        update(row, col);
      });
    } else {
      forEachSheetCommandCell(range, update);
    }
    return operations;
  });
}
