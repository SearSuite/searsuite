/** @jest-environment node */
import { createHeadlessEditor } from '../src';
import { createEmptySheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import { CellType } from '@searsuite/sear-domain-cell-types';
import { GetFormulaCellStatusCommand, waitForFormulaIdle } from '@searsuite/sear-plugin-formula';
import { DeleteDuplicateRowsCommand } from '@searsuite/sear-plugin-duplicate';
import { RedoSheetCommand, UndoSheetCommand } from '@searsuite/sear-plugin-history';
import { SortSheetRangeCommand, SheetSortDirection } from '@searsuite/sear-plugin-sort';
import { MoveSheetRangeCommand } from '@searsuite/sear-plugin-selection';
import { ExportSheetStateCommand } from '@searsuite/sear-assembly-sheet-kernel';

it('009-04 exposes both circular cells without changing the numeric fallback', async () => {
  const sheetState = createEmptySheetDocumentState(50, 10);
  sheetState.sheetData.addItem(30, 0, { type: CellType.Formula, formula: '=A32' });
  sheetState.sheetData.addItem(31, 0, { type: CellType.Formula, formula: '=A31+1' });
  const editor = createHeadlessEditor({ sheetState });
  try {
    await waitForFormulaIdle(editor.commands);
    for (const row of [30, 31]) {
      expect(editor.commands.run(GetFormulaCellStatusCommand, { row, col: 0 }).status).toMatchObject({
        result: 0,
        circularReference: true,
      });
    }
  } finally {
    editor.destroy();
  }
});

it.each(['=SUM(A1:A3', '=1,2', '==1+1', '=1 1'])(
  '009-05–09 keeps invalid source %s and allows unrelated moves',
  async (formula) => {
    const sheetState = createEmptySheetDocumentState(10, 10);
    sheetState.sheetData.addItem(0, 0, { type: CellType.Number, value: 2 });
    sheetState.sheetData.addItem(8, 0, { type: CellType.Formula, formula });
    const editor = createHeadlessEditor({ sheetState });
    try {
      await waitForFormulaIdle(editor.commands);
      const read = () => editor.commands.run(GetFormulaCellStatusCommand, { row: 8, col: 0 }).status;
      expect(read()).toMatchObject({ formula, errorCode: '#VALUE!', dirty: false });
      editor.commands.run(MoveSheetRangeCommand, { source: { start: [0, 0], end: [0, 0] }, target: [0, 2] });
      await waitForFormulaIdle(editor.commands);
      const data = editor.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData;
      expect(data.getItem(0, 2)?.value).toBe(2);
      expect(data.getItem(8, 0)?.formula).toBe(formula);
      expect(read().errorCode).toBe('#VALUE!');
    } finally {
      editor.destroy();
    }
  },
);

it('BUG-112 rewrites references outside duplicate columns and restores formulas and results in one undo', async () => {
  const sheetState = createEmptySheetDocumentState(160, 12);
  for (const [row, value] of [[154, 'Key'], [155, 'a'], [156, 'a']] as const)
    sheetState.sheetData.addItem(row, 7, { type: CellType.String, value });
  sheetState.sheetData.addItem(156, 9, { type: CellType.String, value: '0123' });
  sheetState.sheetData.addItem(157, 9, { type: CellType.Formula, formula: '=ISTEXT(J157)' });
  sheetState.sheetData.addItem(157, 10, { type: CellType.Formula, formula: '=J157' });
  const editor = createHeadlessEditor({ sheetState });
  const status = (row: number, col: number) => editor.commands.run(GetFormulaCellStatusCommand, { row, col }).status;
  const restored = async () => {
    await waitForFormulaIdle(editor.commands);
    const data = editor.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData;
    expect(data.shape[0]).toBe(160);
    expect(data.getItem(156, 9)?.value).toBe('0123');
    expect(status(157, 9)).toMatchObject({ formula: '=ISTEXT(J157)', result: true });
    expect(status(157, 10)).toMatchObject({ formula: '=J157', result: { kind: 'text', value: '0123', numericCoercion: 'allow' } });
  };
  const deleted = async () => {
    await waitForFormulaIdle(editor.commands);
    expect(status(156, 9)).toMatchObject({ formula: '=ISTEXT(#REF!)', result: false });
    expect(status(156, 9).circularReference).toBeFalsy();
    expect(status(156, 10)).toMatchObject({ formula: '=#REF!', errorCode: '#REF!' });
  };
  try {
    await restored();
    editor.commands.run(DeleteDuplicateRowsCommand, {
      anchor: [154, 7], focus: [156, 8], columns: [7], headerRow: true,
    });
    await deleted();
    editor.commands.run(UndoSheetCommand, undefined);
    await restored();
    editor.commands.run(RedoSheetCommand, undefined);
    await deleted();
    editor.commands.run(UndoSheetCommand, undefined);
    await restored();
  } finally {
    editor.destroy();
  }
});

it('009-38 uses the calculated numeric key even immediately after loading', () => {
  const sheetState = createEmptySheetDocumentState(10, 5);
  const cells = [
    { type: CellType.Number, value: 10 },
    { type: CellType.String, value: 'apple' },
    { type: CellType.Number, value: 2 },
    { type: CellType.String, value: 'Banana' },
    { type: CellType.Formula, formula: '=1+2' },
  ];
  cells.forEach((cell, row) => sheetState.sheetData.addItem(row, 0, cell));
  const editor = createHeadlessEditor({ sheetState });
  try {
    editor.commands.run(SortSheetRangeCommand, {
      range: { start: [0, 0], end: [4, 0] },
      keys: [{ column: 0, direction: SheetSortDirection.Ascending }],
      firstRowIsHeader: false,
    });
    const data = editor.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData;
    expect([0, 1, 2, 3, 4].map((row) => data.getItem(row, 0))).toEqual([
      cells[2],
      cells[4],
      cells[0],
      cells[1],
      cells[3],
    ]);
  } finally {
    editor.destroy();
  }
});
