import {
  createSheetTransaction,
  normalizeSheetCommandRange,
  type SheetRangeInput,
  defineSheetCommand,
  type SheetCommandResult,
  type SheetCommandBus,
  type SheetQueryRegistry,
} from '@searsuite/sear-assembly-commands';
import { Pipeline } from '@searsuite/sear-assembly-plugin';
import { SearError } from '@searsuite/sear-foundation-error';
import { deepEqual } from '@searsuite/sear-foundation-utils';
import { CellType, type CellMatrixElement } from '@searsuite/sear-domain-cell-types';
import { stringToRichDoc } from '@searsuite/sear-domain-doc';
import { createUpdateCellOTOperation } from '@searsuite/sear-domain-ot';
import { SheetDataPlugin } from '@searsuite/sear-plugin-sheet-data';
import { ReadSheetCellDataQuery } from '@searsuite/sear-domain-sheet';
import { type CellDocumentFormatting } from './SheetCellEditorOptions';

interface TextStyleAttributes {
  readonly attrs: Readonly<Record<string, unknown>>;
}

/** Apply independent text attributes to explicitly addressed ranges in order. */
export interface SheetRangeTextStyleInput {
  readonly styles: readonly (SheetRangeInput & TextStyleAttributes)[];
}

/** Counts unique stored cells across all selected ranges and samples their effective text attributes. */
export interface SheetRangeTextStyleResult extends SheetCommandResult {
  readonly changedCells: number;
  readonly unchangedCells: number;
  readonly skippedNonTextCells: number;
  readonly sample: readonly { row: number; col: number; style: Readonly<Record<string, unknown>> }[];
}

/** Applies text styles to the complete content of text cells in explicit styled ranges. */
export const SetRangeCellTextStyleCommand = defineSheetCommand<SheetRangeTextStyleInput, SheetRangeTextStyleResult>(
  'range.setCellTextStyle',
);

export function registerSheetRangeTextStyleCommand(
  commands: SheetCommandBus,
  queries: SheetQueryRegistry,
  formatting: CellDocumentFormatting,
): void {
  commands.register(SetRangeCellTextStyleCommand, (input) => {
    const data = queries.run(ReadSheetCellDataQuery, void 0);
    const dimensions = { getRowCount: () => data.shape[0], getColumnCount: () => data.shape[1] };
    if (!Array.isArray(input.styles) || input.styles.length === 0)
      throw new SearError('Provide at least one text style range.');
    const operations: ReturnType<typeof createUpdateCellOTOperation<CellMatrixElement>>[] = [];
    const cells = new Map<
      string,
      {
        previous: CellMatrixElement;
        row: number;
        col: number;
        attrs: Readonly<Record<string, unknown>>;
      }
    >();
    let unchangedCells = 0;
    let skippedNonTextCells = 0;
    const sample: { row: number; col: number; style: Readonly<Record<string, unknown>> }[] = [];
    for (const entry of input.styles) {
      const range = normalizeSheetCommandRange(entry, dimensions);
      const { attrs } = entry;
      if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs))
        throw new SearError('Provide text style attributes.');
      const collectCell = (previous: CellMatrixElement, row: number, col: number): void => {
        const key = `${row}:${col}`;
        const prior = cells.get(key);
        cells.set(key, { previous, row, col, attrs: prior ? { ...prior.attrs, ...attrs } : attrs });
      };
      if (data.forEachStoredInRange) {
        data.forEachStoredInRange(...range.start, ...range.end, collectCell);
        continue;
      }
      for (let row = range.start[0]; row <= range.end[0]; row += 1) {
        for (let col = range.start[1]; col <= range.end[1]; col += 1) {
          const previous = data.getItem(row, col);
          if (previous) collectCell(previous, row, col);
        }
      }
    }
    for (const { previous, row, col, attrs } of cells.values()) {
      if (previous.type !== CellType.String && previous.type !== CellType.RichText) {
        skippedNonTextCells++;
        continue;
      }
      const document =
        typeof previous.value === 'string'
          ? stringToRichDoc(previous.value)
          : Array.isArray(previous.value)
          ? previous.value
          : null;
      if (!document) continue;
      const current = formatting.capture(document);
      const next = formatting.apply(document, { ...current, ...attrs });
      const effectiveStyle = formatting.capture(next);
      if (sample.length < 8) sample.push({ row, col, style: effectiveStyle });
      // A plain string has one style. Preserve its cell type when formatting changes nothing.
      const unchanged =
        previous.type === CellType.String ? deepEqual(current, effectiveStyle) : deepEqual(document, next);
      if (unchanged) {
        unchangedCells++;
        continue;
      }
      const value: CellMatrixElement = { type: CellType.RichText, value: next };
      operations.push(createUpdateCellOTOperation<CellMatrixElement>([row, col], value, previous));
    }
    return {
      id: SetRangeCellTextStyleCommand.id,
      execute: () => ({
        pipeline: Pipeline.fromTransaction(
          SetRangeCellTextStyleCommand.id,
          createSheetTransaction(SheetDataPlugin.pluginKey, operations),
        ),
        changedCells: operations.length,
        unchangedCells,
        skippedNonTextCells,
        sample,
      }),
    };
  });
}
