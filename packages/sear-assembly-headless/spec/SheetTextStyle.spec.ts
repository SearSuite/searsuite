/** @jest-environment node */

import { createHeadlessEditor } from '../src';
import { ExportSheetStateCommand } from '@searsuite/sear-assembly-sheet-kernel';
import { createEmptySheetDocumentState } from '@searsuite/sear-assembly-sheet-state';

import { SetRangeCellTextStyleCommand } from '@searsuite/sear-plugin-cell-editor';
import { SetRangeTextWrapCommand, type SheetCellTextStyle } from '@searsuite/sear-plugin-cell-format';
import { CSRMatrix } from '@searsuite/sear-domain-matrix';
import { ReadSheetCellStyleQuery } from '@searsuite/sear-assembly-commands';
import { RedoSheetCommand, UndoSheetCommand } from '@searsuite/sear-plugin-history';

it('BUG-583 styles complete text cells in an explicit range and undoes in one step', () => {
  const state = createEmptySheetDocumentState(3, 3);
  state.sheetData.addItem(0, 0, { type: 'string', value: 'apple' });
  state.sheetData.addItem(1, 1, { type: 'string', value: 'pear' });
  state.sheetData.addItem(1, 0, { type: 'number', value: 42 });
  const editor = createHeadlessEditor({ sheetState: state });
  const read = () => editor.commands.run(ExportSheetStateCommand, void 0).sheetState.sheetData;
  try {
    const range = { anchor: [0, 0], focus: [1, 1] } as const;
    const unsupported = editor.commands.run(SetRangeCellTextStyleCommand, { styles: [{ ...range, attrs: { unknownStyle: true } }] });
    expect(unsupported).toMatchObject({ success: true, changedCells: 0, unchangedCells: 2 });
    expect(read().getItem(0, 0)?.type).toBe('string');
    const first = editor.commands.run(SetRangeCellTextStyleCommand, { styles: [{ ...range,
      attrs: { bold: true, italic: true, underline: true, strikethrough: true, fontFamily: 'Georgia', fontSize: 16 },
    }] });
    expect(first).toMatchObject({
      success: true, changedCells: 4, skippedNonTextCells: 0, unchangedCells: 0,
      execution: { operationCount: 4 }, sample: Array.from({ length: 4 }, () => ({ style: { bold: true } })),
    });
    const repeat = editor.commands.run(SetRangeCellTextStyleCommand, { styles: [{ ...range, attrs: { bold: true } }] });
    expect(repeat).toMatchObject({ success: true, changedCells: 0, unchangedCells: 4, skippedNonTextCells: 0 });
    for (const [row, col, text] of [
      [0, 0, 'apple'],
      [1, 1, 'pear'],
    ] as const) {
      const cell = read().getItem(row, col);
      expect(cell?.type).toBe('richtext');
      expect(cell?.value).toEqual([
        expect.objectContaining({
          type: 'paragraph',
          content: [
            expect.objectContaining({
              text,
              attrs: {
                textStyle: expect.objectContaining({
                  bold: true,
                  italic: true,
                  underline: true,
                  strikethrough: true,
                  fontFamily: 'Georgia',
                  fontSize: 16,
                }),
              },
            }),
          ],
        }),
      ]);
    }
    editor.commands.run(UndoSheetCommand, void 0);
    expect(read().getItem(0, 0)).toEqual({ type: 'string', value: 'apple' });
    expect(read().getItem(1, 1)).toEqual({ type: 'string', value: 'pear' });
  } finally {
    editor.destroy();
  }
});

it('wraps empty and populated ranges atomically and preserves existing font settings', () => {
  const cellTextStyles = new CSRMatrix<SheetCellTextStyle | null>(undefined, [16, 6]);
  cellTextStyles.addItem(8, 2, { bold: true });
  const state = { ...createEmptySheetDocumentState(16, 6), cellTextStyles };
  state.sheetData.addItem(8, 2, { type: 'string', value: '观察要点' });
  const editor = createHeadlessEditor({ sheetState: state });
  const details = { anchor: [8, 2], focus: [15, 2], wrap: true } as const;
  const evidence = { anchor: [8, 5], focus: [15, 5], wrap: true } as const;
  const style = (row: number, column: number) => editor.queries.run(ReadSheetCellStyleQuery, [row, column]).textStyle;
  try {
    expect(() => editor.commands.run(SetRangeTextWrapCommand, {
      ranges: [details, { ...evidence, focus: [16, 5] }],
    })).toThrow();
    expect(style(8, 2)?.wrap).toBeUndefined();
    const receipt = editor.commands.run(SetRangeTextWrapCommand, { ranges: [details, evidence] });
    expect(receipt).toMatchObject({ success: true, execution: { operationCount: 16 } });
    expect(style(8, 2)).toMatchObject({ bold: true, wrap: true });
    expect(style(15, 5)?.wrap).toBe(true);
    editor.commands.run(UndoSheetCommand, undefined);
    expect(style(8, 2)).toMatchObject({ bold: true });
    expect(style(8, 2)?.wrap).toBeUndefined();
    expect(style(15, 5)?.wrap).toBeUndefined();
    editor.commands.run(RedoSheetCommand, undefined);
    editor.commands.run(SetRangeTextWrapCommand, { ranges: [
      { ...details, wrap: false }, { ...evidence, wrap: false }, { ...details, focus: [8, 2] },
    ] });
    const saved = editor.commands.run(ExportSheetStateCommand, undefined).sheetState;
    expect(saved.cellTextStyles?.getItem(8, 2)).toEqual({ bold: true, wrap: true });
    expect(saved.cellTextStyles?.getItem(15, 5)).toBeNull();
    expect(saved.sheetData.getItem(8, 2)).toEqual({ type: 'string', value: '观察要点' });
    expect(saved.sheetData.getItem(15, 5)).toBeNull();
  } finally {
    editor.destroy();
  }
});

it('BUGS-93 styles numeric, formula and blank cells without changing their data and undoes once', () => {
  const state = createEmptySheetDocumentState(3, 3);
  state.sheetData.addItem(0, 0, { type: 'number', value: 42 });
  state.sheetData.addItem(0, 1, { type: 'formula', formula: '=A1*2' });
  const editor = createHeadlessEditor({ sheetState: state });
  const read = () => editor.commands.run(ExportSheetStateCommand, undefined).sheetState;
  try {
    editor.commands.run(SetRangeCellTextStyleCommand, { styles: [{ anchor: [0, 0], focus: [0, 2],
      attrs: { bold: true, italic: true, underline: true, strikethrough: true, color: '#ff0000' } }] });
    const styled = read();
    expect(styled.sheetData.getItem(0, 0)).toEqual({ type: 'number', value: 42 });
    expect(styled.sheetData.getItem(0, 1)).toEqual({ type: 'formula', formula: '=A1*2' });
    expect(styled.sheetData.getItem(0, 2)).toBeNull();
    for (let col = 0; col < 3; col++) expect(styled.cellTextStyles?.getItem(0, col)).toMatchObject({ bold: true, italic: true, underline: true, strikethrough: true, color: '#ff0000' });
    editor.commands.run(UndoSheetCommand, undefined);
    for (let col = 0; col < 3; col++) expect(read().cellTextStyles?.getItem(0, col)).toBeNull();
    editor.commands.run(RedoSheetCommand, undefined);
    expect(read().cellTextStyles?.getItem(0, 2)?.bold).toBe(true);
  } finally { editor.destroy(); }
});

it('groups formatting commands from one confirmation without joining the next edit', () => {
  const state = createEmptySheetDocumentState(3, 3);
  state.sheetData.addItem(0, 0, { type: 'string', value: 'Hi' });
  const editor = createHeadlessEditor({ sheetState: state });
  const read = () => editor.commands.run(ExportSheetStateCommand, undefined).sheetState;
  const range = { anchor: [0, 0], focus: [0, 0] } as const;
  try {
    editor.commands.withHistoryGroup(() => {
      editor.commands.run(SetRangeCellTextStyleCommand, { styles: [{ ...range, attrs: { fontSize: 18 } }] });
      editor.commands.run(SetRangeTextWrapCommand, { ranges: [{ ...range, wrap: true }] });
    });
    editor.commands.run(SetRangeTextWrapCommand, { ranges: [{ ...range, wrap: false }] });
    editor.commands.run(UndoSheetCommand, undefined);
    expect(read().cellTextStyles?.getItem(0, 0)?.wrap).toBe(true);
    editor.commands.run(UndoSheetCommand, undefined);
    expect(read().sheetData.getItem(0, 0)).toEqual({ type: 'string', value: 'Hi' });
    expect(read().cellTextStyles?.getItem(0, 0)?.wrap).toBeFalsy();
    editor.commands.run(RedoSheetCommand, undefined);
    expect(read().sheetData.getItem(0, 0)?.type).toBe('richtext');
    expect(read().cellTextStyles?.getItem(0, 0)?.wrap).toBe(true);
  } finally { editor.destroy(); }
});
