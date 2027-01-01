import { ReadSheetCellTextStyleQuery, SheetCellTextStylePlugin, type SheetCellTextStyle } from '@searsuite/sear-plugin-cell-format';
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
import { type CellFormatTransferRegistry, type CellMatrixElement } from '@searsuite/sear-domain-cell-types';
import { createUpdateCellOTOperation, MatrixCellUpdateIntent } from '@searsuite/sear-domain-ot';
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

/** Counts unique cells across all selected ranges and samples their effective text attributes. */
export interface SheetRangeTextStyleResult extends SheetCommandResult {
  readonly changedCells: number;
  readonly unchangedCells: number;
  readonly skippedNonTextCells: number;
  readonly sample: readonly { row: number; col: number; style: Readonly<Record<string, unknown>> }[];
}

/** Applies text styles to the content and typography of cells in explicit styled ranges. */
export const SetRangeCellTextStyleCommand = defineSheetCommand<SheetRangeTextStyleInput, SheetRangeTextStyleResult>(
  'range.setCellTextStyle',
);

export function registerSheetRangeTextStyleCommand(
  commands: SheetCommandBus,
  queries: SheetQueryRegistry,
  formatting: CellDocumentFormatting,
  codecs: CellFormatTransferRegistry,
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
        previous: CellMatrixElement | null;
        row: number;
        col: number;
        attrs: Readonly<Record<string, unknown>>;
      }
    >();
    const styleReader = queries.has(ReadSheetCellTextStyleQuery) ? queries.run(ReadSheetCellTextStyleQuery, undefined) : undefined;
    const styleOperations: ReturnType<typeof createUpdateCellOTOperation<SheetCellTextStyle>>[] = [];
    let unchangedCells = 0;
    let skippedNonTextCells = 0;
    const sample: { row: number; col: number; style: Readonly<Record<string, unknown>> }[] = [];
    for (const entry of input.styles) {
      const range = normalizeSheetCommandRange(entry, dimensions);
      const { attrs } = entry;
      if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs))
        throw new SearError('Provide text style attributes.');
      const collectCell = (previous: CellMatrixElement | null, row: number, col: number): void => {
        const key = `${row}:${col}`;
        const prior = cells.get(key);
        cells.set(key, { previous, row, col, attrs: prior ? { ...prior.attrs, ...attrs } : attrs });
      };
      if (styleReader && Object.keys(formatting.readTypography(attrs)).length > 0) {
        for (let row = range.start[0]; row <= range.end[0]; row++)
          for (let col = range.start[1]; col <= range.end[1]; col++) collectCell(data.getItem(row, col), row, col);
        continue;
      }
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
      const content = previous && codecs.applyTextStyle(previous, attrs);
      if (!content) {
        const attributes = formatting.readTypography(attrs);
        if (!styleReader || Object.keys(attributes).length === 0) { skippedNonTextCells++; continue; }
        const before = styleReader.getItem(row, col);
        const next = { ...before, ...attributes };
        if (deepEqual(before ?? {}, next)) { unchangedCells++; continue; }
        styleOperations.push(createUpdateCellOTOperation<SheetCellTextStyle>([row, col], next, before));
        if (sample.length < 8) sample.push({ row, col, style: { ...next } });
        continue;
      }
      if (sample.length < 8) sample.push({ row, col, style: content.style });
      if (deepEqual(previous, content.cell)) {
        unchangedCells++;
        continue;
      }
      operations.push(createUpdateCellOTOperation<CellMatrixElement>([row, col], content.cell, previous, MatrixCellUpdateIntent.Formatting));
    }
    const pipeline = Pipeline.fromTransaction(
      SetRangeCellTextStyleCommand.id,
      createSheetTransaction(SheetDataPlugin.pluginKey, operations),
    );
    if (styleOperations.length > 0)
      pipeline.addTransaction('cell-typography', createSheetTransaction(SheetCellTextStylePlugin.pluginKey, styleOperations));
    return {
      id: SetRangeCellTextStyleCommand.id,
      execute: () => ({
        pipeline,
        changedCells: operations.length + styleOperations.length,
        unchangedCells,
        skippedNonTextCells,
        sample,
      }),
    };
  });
}
