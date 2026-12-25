/** @jest-environment node */
import { createHeadlessEditor } from '../src';
import { createEmptySheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import { InsertRowCommand } from '@searsuite/sear-assembly-commands';
import { GetActiveCell, SelectRangeCommand } from '@searsuite/sear-plugin-selection';
import { ExportSheetStateCommand } from '@searsuite/sear-assembly-sheet-kernel';

describe('Sheet input boundaries', () => {
  it.each([999, 1.5, NaN])('009-13–15 rejects invalid coordinate %s before changing sparse storage', (index) => {
    const { sheetData } = createEmptySheetDocumentState(10, 10);
    const cell = { type: 'number', value: 21 };
    expect(() => sheetData.addItem(index, 0, cell)).toThrow();
    expect(() => sheetData.addItem(0, index, cell)).toThrow();
    expect(sheetData.shape).toEqual([10, 10]);
    sheetData.addItem(9, 9, cell);
    expect(sheetData.getItem(9, 9)).toEqual(cell);
  });

  it('009-22 rejects an out-of-sheet active cell and preserves the last selection', () => {
    const editor = createHeadlessEditor({ sheetState: createEmptySheetDocumentState(1000, 26) });
    try {
      editor.commands.run(SelectRangeCommand, { anchor: [1, 0], focus: [1, 0] });
      expect(() => editor.commands.run(SelectRangeCommand, { anchor: [5000, 0], focus: [5000, 0] })).toThrow();
      expect(editor.queries.run(GetActiveCell, undefined)).toEqual([1, 0]);
    } finally {
      editor.destroy();
    }
  });

  it('009-25 rejects oversized dense inserts atomically and remains writable', () => {
    const sheetState = createEmptySheetDocumentState(10, 10);
    sheetState.sheetData.addItem(0, 0, { type: 'number', value: 21 });
    const editor = createHeadlessEditor({ sheetState });
    try {
      expect(() => editor.commands.run(InsertRowCommand, { index: 0, count: 1_000_000 })).toThrow(/atomic edit budget/);
      expect(editor.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData.shape).toEqual([10, 10]);
      editor.commands.run(InsertRowCommand, { index: 0 });
      const data = editor.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData;
      expect(data.shape).toEqual([11, 10]);
      expect(data.getItem(1, 0)?.value).toBe(21);
    } finally {
      editor.destroy();
    }
  });
});
