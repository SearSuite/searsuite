import { ExportSheetStateCommand } from '@searsuite/sear-assembly-sheet-kernel';
/** @jest-environment node */

import { createHeadlessEditor, createHeadlessWorkbookEditor, type HeadlessWorkbookEditor } from '../src';
import {
  ActivateWorkbookSheetCommand,
  RenameWorkbookSheetCommand, MoveWorkbookSheetCommand,
  RemoveWorkbookSheetCommand,
  UndoWorkbookCommand,
  ExportWorkbookStateCommand,
  SetWorkbookFormulaTableCommand,
  WorkbookFormulaObjectsMetadataKey,
  WorkbookStructureMoveError,
  WorkbookFormulaPlugin,
} from '@searsuite/sear-assembly-workbook-kernel';
import { MoveRowsCommand, InsertRowCommand, DeleteRowCommand, DeleteColumnCommand } from '@searsuite/sear-assembly-commands';
import { CopyRangeCommand, PasteRangeCommand } from '@searsuite/sear-plugin-clipboard';
import { UndoSheetCommand, RedoSheetCommand } from '@searsuite/sear-plugin-history';
import { createWorkbookDocumentState, WorkbookError } from '@searsuite/sear-domain-workbook';
import { FormulaCalculationTraceObservation, GetFormulaCellStatusCommand, waitForFormulaIdle } from '@searsuite/sear-plugin-formula';
import { CommitCellEditCommand, HandleDocumentInputCommand, OpenCellEditorCommand } from '@searsuite/sear-plugin-cell-editor';
import { SheetMatrix } from '@searsuite/sear-domain-sheet';
import { AlignmentMatrix, VerticalAlignmentMatrix } from '@searsuite/sear-plugin-alignment';
import { CellFillMatrix } from '@searsuite/sear-plugin-cell-fill';
import { CellHighlightMatrix } from '@searsuite/sear-plugin-cell-highlight';
import { DuplicateMatrix } from '@searsuite/sear-plugin-duplicate';
import { CellFormatMatrix } from '@searsuite/sear-plugin-cell-format';
import { CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import { CellType } from '@searsuite/sear-domain-cell-types';
import { FormulaBatchFlushedEventType, FormulaDateSystem } from '@searsuite/sear-domain-formula-engine';
import { ColumnShapeDimensionsCSRMatrix, CSRMatrix, RowShapeDimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';
import type { SheetDocumentState } from '@searsuite/sear-assembly-sheet-state';

function createSheetState(
  cells: Array<[number, number, unknown]>,
  shape: [number, number] = [6, 6],
): SheetDocumentState {
  const sheetData = new SheetMatrix(void 0, shape);
  for (const [row, col, value] of cells) sheetData.addItem(row, col, value as never);

  const rowSizes = new RowShapeDimensionsCSRMatrix(void 0, [1, shape[0]]);
  const columnSizes = new ColumnShapeDimensionsCSRMatrix(void 0, [1, shape[1]]);
  rowSizes.setDefaultValue(24);
  columnSizes.setDefaultValue(100);

  return {
    sheetData,
    rowSizes,
    columnSizes,
    cellAlignments: new AlignmentMatrix(void 0, shape),
    cellVerticalAlignments: new VerticalAlignmentMatrix(void 0, shape),
    cellFills: new CellFillMatrix(void 0, shape),
    cellHighlights: new CellHighlightMatrix(void 0, shape),
    duplicates: new DuplicateMatrix(void 0, shape),
    cellFormats: new CellFormatMatrix(void 0, shape),
    rowHiddenOriginalSizes: new CSRMatrix<number>(void 0, [1, shape[0]]),
    columnHiddenOriginalSizes: new CSRMatrix<number>(void 0, [1, shape[1]]),
    cellMerges: new CellMergeMatrix(void 0, shape),
  };
}

function formulaStatus(editor: { commands: { run: Function } }, row: number, col: number) {
  return editor.commands.run(GetFormulaCellStatusCommand, { row, col }).status;
}

describe('headless formula and workbook runtime', () => {
  it('BUGS-78 rejects malformed table arguments with a workbook error and accepts a later valid table', () => {
    const workbook = createHeadlessWorkbookEditor({ documentState: createWorkbookDocumentState<SheetDocumentState>({
      id: 'bugs-78', sheets: [{ id: 'main', name: 'Sheet1' }], sheetStates: { main: createSheetState([]) },
    }) });
    try {
      const before = workbook.document.getState();
      const invalidInputs = [
        null,
        {},
        { name: 'T1', range: 'Sheet1!A1:B3' },
        { name: 'T1', sheet: 42, range: 'A1:B3' },
        { name: 'T1', sheet: 'Sheet1', range: 'A1:' },
      ];
      for (const input of invalidInputs) {
        expect(() => workbook.commands.run(SetWorkbookFormulaTableCommand, input as never)).toThrow(WorkbookError);
        expect(workbook.document.getState()).toEqual(before);
      }
      workbook.commands.run(SetWorkbookFormulaTableCommand, { name: 'Data', sheet: 'Sheet1', range: 'A1:B3', headers: true });
      expect(workbook.document.getState().metadata).toMatchObject({ [WorkbookFormulaObjectsMetadataKey]: { tables: [{ name: 'Data', sheet: 'Sheet1', range: 'A1:B3' }] } });
    } finally { workbook.destroy(); }
  });

  it('BUGS-18 reports unapplied workbook history instead of claiming a sheet edit was undone', async () => {
    const workbook = createHeadlessWorkbookEditor({ plugins: [WorkbookFormulaPlugin], documentState: createWorkbookDocumentState<SheetDocumentState>({
      id: 'bugs-18', sheets: [{ id: 'main', name: 'Main' }],
      sheetStates: { main: createSheetState([[0, 0, { type: CellType.Number, value: 10 }], [1, 0, { type: CellType.Number, value: 20 }]]) },
    }) });
    try {
      const editor = workbook.sheets.getActiveEditor();
      editor.commands.run(DeleteRowCommand, { index: 0, count: 1 });
      const receipt = await workbook.commands.run(UndoWorkbookCommand, undefined);
      expect(receipt.result.applied).toBe(false);
      expect(editor.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData.getItem(0, 0)?.value).toBe(20);
      editor.commands.run(UndoSheetCommand, undefined);
      expect(editor.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData.getItem(0, 0)?.value).toBe(10);
    } finally { workbook.destroy(); }
  });

  it('BUGS-89 shifts cross-sheet references after inserting source rows', async () => {
    const workbook = createHeadlessWorkbookEditor({ plugins: [WorkbookFormulaPlugin], documentState: createWorkbookDocumentState<SheetDocumentState>({
      id: 'bugs-89', sheets: [{ id: 'source', name: 'Sheet1' }, { id: 'target', name: 'Sheet2' }],
      sheetStates: {
        source: createSheetState([[0, 0, { type: CellType.Number, value: 10 }], [1, 0, { type: CellType.Number, value: 20 }]]),
        target: createSheetState([[0, 0, { type: CellType.Formula, formula: '=Sheet1!A1*3' }], [1, 0, { type: CellType.Formula, formula: '=SUM(Sheet1!A1:A2)' }]]),
      },
    }) });
    try {
      workbook.sheets.getActiveEditor().commands.run(InsertRowCommand, { index: 0, count: 1 });
      await workbook.commands.run(ActivateWorkbookSheetCommand, { sheetId: 'target' });
      const editor = workbook.sheets.getActiveEditor();
      await waitForFormulaIdle(editor.commands);
      const data = editor.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData;
      expect(data.getItem(0, 0)?.formula).toBe('=Sheet1!A2*3');
      expect(data.getItem(1, 0)?.formula).toBe('=SUM(Sheet1!A2:A3)');
      expect(formulaStatus(editor, 0, 0).result).toBe(30);
      expect(formulaStatus(editor, 1, 0).result).toBe(30);
      const saved = (await workbook.commands.run(ExportWorkbookStateCommand, undefined)).result.documentState;
      const restored = createHeadlessWorkbookEditor({ documentState: saved, plugins: [WorkbookFormulaPlugin] });
      try {
        await restored.commands.run(ActivateWorkbookSheetCommand, { sheetId: 'target' });
        const target = restored.sheets.getActiveEditor(); await waitForFormulaIdle(target.commands);
        expect(formulaStatus(target, 0, 0).result).toBe(30);
        expect(formulaStatus(target, 1, 0).result).toBe(30);
      } finally { restored.destroy(); }
    } finally { workbook.destroy(); }
  });

  it.each([DeleteRowCommand, DeleteColumnCommand])(
    'BUG-941 restores cross-sheet references after $id, redo and a second undo across remounts',
    async (deletion) => {
      const formula = "='公式示例'!A1";
      const workbook = createHeadlessWorkbookEditor({
        plugins: [WorkbookFormulaPlugin],
        documentState: createWorkbookDocumentState<SheetDocumentState>({
          id: 'bugs-941',
          sheets: [{ id: 'source', name: '公式示例' }, { id: 'target', name: 'Sheet1' }],
          sheetStates: {
            source: createSheetState([[0, 0, { type: CellType.Number, value: 10 }]]),
            target: createSheetState([[0, 0, { type: CellType.Formula, formula }]]),
          },
        }),
      });
      const checkTarget = async (deleted: boolean) => {
        await workbook.commands.run(ActivateWorkbookSheetCommand, { sheetId: 'target' });
        const editor = workbook.sheets.getActiveEditor();
        await waitForFormulaIdle(editor.commands);
        const cell = editor.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData.getItem(0, 0);
        expect(cell?.formula).toBe(deleted ? '=#REF!' : formula);
        expect(formulaStatus(editor, 0, 0).result).toEqual(deleted ? { kind: 'error', code: '#REF!' } : 10);
        await workbook.commands.run(ActivateWorkbookSheetCommand, { sheetId: 'source' });
      };
      try {
        await checkTarget(false);
        workbook.sheets.getActiveEditor().commands.run(deletion, { index: 0 });
        workbook.sheets.getActiveEditor().commands.run(UndoSheetCommand, undefined);
        await checkTarget(false);
        workbook.sheets.getActiveEditor().commands.run(RedoSheetCommand, undefined);
        await checkTarget(true);
        workbook.sheets.getActiveEditor().commands.run(UndoSheetCommand, undefined);
        await checkTarget(false);
      } finally {
        workbook.destroy();
      }
    },
  );

  it('BUGS-19 rewrites references when their source sheet is removed', async () => {
    const workbook = createHeadlessWorkbookEditor({ plugins: [WorkbookFormulaPlugin], documentState: createWorkbookDocumentState<SheetDocumentState>({
      id: 'bugs-19', sheets: [{ id: 'source', name: 'Sheet1' }, { id: 'target', name: 'Sheet2' }],
      sheetStates: { source: createSheetState([[0, 0, { type: CellType.Number, value: 10 }]]),
        target: createSheetState([[0, 0, { type: CellType.Formula, formula: '=Sheet1!A1*3' }]]) },
    }) });
    try {
      await workbook.commands.run(RemoveWorkbookSheetCommand, { sheetId: 'source' });
      const editor = workbook.sheets.getActiveEditor(); await waitForFormulaIdle(editor.commands);
      const cell = editor.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData.getItem(0, 0);
      expect(cell?.formula).toBe('=#REF!A1*3');
      expect(formulaStatus(editor, 0, 0).result).toEqual({ kind: 'error', code: '#REF!' });
      const saved = (await workbook.commands.run(ExportWorkbookStateCommand, undefined)).result.documentState;
      const restored = createHeadlessWorkbookEditor({ documentState: saved, plugins: [WorkbookFormulaPlugin] });
      try {
        const target = restored.sheets.getActiveEditor(); await waitForFormulaIdle(target.commands);
        expect(formulaStatus(target, 0, 0).result).toEqual({ kind: 'error', code: '#REF!' });
      } finally { restored.destroy(); }
      await workbook.commands.run(UndoWorkbookCommand, undefined);
      await workbook.commands.run(ActivateWorkbookSheetCommand, { sheetId: 'target' });
      const target = workbook.sheets.getActiveEditor(); await waitForFormulaIdle(target.commands);
      expect(formulaStatus(target, 0, 0).result).toBe(30);
    } finally { workbook.destroy(); }
  });

  it('uses per-workbook iteration settings for circular formulas', async () => {
    const makeWorkbook = (id: string, enabled: boolean) =>
      createHeadlessWorkbookEditor({
        documentState: createWorkbookDocumentState<SheetDocumentState>({
          id,
          sheets: [{ id: 'main', name: 'Main' }],
          sheetStates: { main: createSheetState([[0, 0, { type: CellType.Formula, formula: '=A1/2+1' }]], [2, 2]) },
        }),
        iteration: { enabled, maxIterations: 100, maxChange: 1e-9 },
      });
    const iterative = makeWorkbook('iterative', true);
    const ordinary = makeWorkbook('ordinary', false);
    try {
      const iterativeSheet = iterative.sheets.getActiveEditor();
      const ordinarySheet = ordinary.sheets.getActiveEditor();
      await Promise.all([waitForFormulaIdle(iterativeSheet.commands), waitForFormulaIdle(ordinarySheet.commands)]);
      expect(formulaStatus(iterativeSheet, 0, 0).result).toBeCloseTo(2, 8);
      expect(formulaStatus(ordinarySheet, 0, 0).result).toBe(0);
    } finally {
      ordinary.destroy();
      iterative.destroy();
    }
  });

  it('BUGS-87 reports a mutual circular reference and recalculates after it is removed', async () => {
    const editor = createHeadlessEditor({ sheetState: createSheetState([]) });
    try {
      const onCircular = jest.fn();
      editor.observations.subscribe(FormulaCalculationTraceObservation, (event) => {
        if (event.type === FormulaBatchFlushedEventType && event.circularReferences) onCircular(event.circularReferences);
      });
      const write = (column: number, text: string) => {
        editor.commands.run(OpenCellEditorCommand, { row: 0, column, replaceContent: true });
        editor.commands.run(HandleDocumentInputCommand, { kind: 'text', text });
        editor.commands.run(CommitCellEditCommand, undefined);
      };
      write(0, '=B1+1');
      write(1, '=A1+1');
      await waitForFormulaIdle(editor.commands);
      expect(formulaStatus(editor, 0, 0).result).toBe(0);
      expect(formulaStatus(editor, 0, 1).result).toBe(0);
      expect(onCircular).toHaveBeenCalledWith(expect.arrayContaining([{ row: 0, col: 0 }, { row: 0, col: 1 }]));
      write(1, '5');
      await waitForFormulaIdle(editor.commands);
      expect(formulaStatus(editor, 0, 0).result).toBe(6);
      expect(onCircular).toHaveBeenCalledTimes(1);
    } finally {
      editor.destroy();
    }
  });

  it('keeps workbook date systems isolated', async () => {
    const createBook = (id: string, dateSystem?: FormulaDateSystem) =>
      createHeadlessWorkbookEditor({
        documentState: createWorkbookDocumentState<SheetDocumentState>({
          id,
          sheets: [{ id: 'main', name: 'Main' }],
          sheetStates: { main: createSheetState([[0, 0, { type: CellType.Formula, formula: '=DATE(1904,2,29)' }]]) },
        }),
        ...(dateSystem === undefined ? {} : { dateSystem }),
      });
    const ordinary = createBook('date-1900');
    const alternate = createBook('date-1904', FormulaDateSystem.Excel1904);
    try {
      const ordinarySheet = ordinary.sheets.getActiveEditor();
      const alternateSheet = alternate.sheets.getActiveEditor();
      await Promise.all([waitForFormulaIdle(ordinarySheet.commands), waitForFormulaIdle(alternateSheet.commands)]);
      expect(formulaStatus(ordinarySheet, 0, 0).result).toBe(1521);
      expect(formulaStatus(alternateSheet, 0, 0).result).toBe(59);
    } finally {
      alternate.destroy();
      ordinary.destroy();
    }
  });

  it('propagates qualified whole-column counts into local formulas on different sheets', async () => {
    const summary = (offset: number) => createSheetState([
      [0, 0, { type: CellType.Formula, formula: "=COUNTIFS('Raw data'!$A:$A,0)" }],
      [1, 0, { type: CellType.Number, value: offset }],
      [0, 1, { type: CellType.Formula, formula: '=SUM(A1:A2)' }],
    ], [2, 2]);
    const documentState = createWorkbookDocumentState<SheetDocumentState>({
      id: 'qualified-columns',
      sheets: [{ id: 'a', name: 'First' }, { id: 'raw', name: 'Raw data', hidden: true }, { id: 'b', name: 'Second' }],
      sheetStates: {
        a: summary(2), b: summary(7),
        raw: createSheetState([[4, 0, { type: CellType.Number, value: 0 }]], [6, 2]),
      },
    });
    const workbook = createHeadlessWorkbookEditor({ documentState, plugins: [WorkbookFormulaPlugin] });
    try {
      for (const [sheetId, expected] of [['a', 3], ['b', 8]] as const) {
        workbook.commands.run(ActivateWorkbookSheetCommand, { sheetId });
        const sheet = workbook.sheets.getActiveEditor();
        await waitForFormulaIdle(sheet.commands);
        expect(formulaStatus(sheet, 0, 0).result).toBe(1);
        expect(formulaStatus(sheet, 0, 1).result).toBe(expected);
      }
    } finally {
      workbook.destroy();
    }
  });

  it('reports the workbook result for a cross-sheet formula', async () => {
    const documentState = createWorkbookDocumentState<SheetDocumentState>({
      id: 'cross-sheet-status',
      sheets: [
        { id: 'north', name: 'North' },
        { id: 'summary', name: 'Summary' },
      ],
      sheetStates: {
        north: createSheetState([[0, 0, { type: CellType.Number, value: 19 }]], [2, 2]),
        summary: createSheetState([[0, 0, { type: CellType.Formula, formula: '=North!A1+23' }]], [2, 2]),
      },
    });
    const workbook = createHeadlessWorkbookEditor({ documentState, plugins: [WorkbookFormulaPlugin] });
    try {
      workbook.commands.run(ActivateWorkbookSheetCommand, { sheetId: 'summary' });
      const editor = workbook.sheets.getActiveEditor();
      await waitForFormulaIdle(editor.commands);
      expect(formulaStatus(editor, 0, 0).result).toBe(42);
    } finally {
      workbook.destroy();
    }
  });

  it('keeps formula results correct when inverse reference updates precede row swaps', async () => {
    const documentState = createWorkbookDocumentState<SheetDocumentState>({
      id: 'axis-move-book',
      sheets: [{ id: 'sheet-1', name: 'Inputs' }],
      sheetStates: {
        'sheet-1': createSheetState(
          [
            [0, 0, { type: CellType.Number, value: 7 }],
            [1, 0, { type: CellType.Number, value: 9 }],
            [1, 1, { type: CellType.Formula, formula: '=$A$1+A2' }],
          ],
          [4, 4],
        ),
      },
    });
    const workbook = createHeadlessWorkbookEditor({ documentState, plugins: [WorkbookFormulaPlugin] });
    try {
      const editor = workbook.sheets.getActiveEditor();
      editor.commands.run(MoveRowsCommand, { index: 0, count: 2, before: 4 });
      await waitForFormulaIdle(editor.commands);
      expect(formulaStatus(editor, 3, 1).result).toBe(16);
      editor.commands.run(UndoSheetCommand, undefined);
      await waitForFormulaIdle(editor.commands);
      expect(formulaStatus(editor, 1, 1).result).toBe(16);
      editor.commands.run(RedoSheetCommand, undefined);
      await waitForFormulaIdle(editor.commands);
      expect(formulaStatus(editor, 3, 1).result).toBe(16);
    } finally {
      workbook.destroy();
    }
  });
  it('rejects an affected cross-sheet qualified dependent before mutating rows', () => {
    const documentState = createWorkbookDocumentState<SheetDocumentState>({
      id: 'qualified-axis-book',
      sheets: [
        { id: 'sheet-1', name: 'Inputs' },
        { id: 'sheet-2', name: 'Summary' },
      ],
      sheetStates: {
        'sheet-1': createSheetState([[0, 0, { type: CellType.Number, value: 7 }]], [4, 4]),
        'sheet-2': createSheetState([[0, 0, { type: CellType.Formula, formula: '=Inputs!A1' }]], [4, 4]),
      },
    });
    const workbook = createHeadlessWorkbookEditor({ documentState, plugins: [WorkbookFormulaPlugin] });
    try {
      expect(() => workbook.sheets.getActiveEditor().commands.run(MoveRowsCommand, { index: 0, before: 4 })).toThrow(
        WorkbookStructureMoveError,
      );
    } finally {
      workbook.destroy();
    }
  });
  it('evaluates a multi-level SUM/COUNT dependency graph in Node', async () => {
    const editor = createHeadlessEditor({
      sheetState: createSheetState([
        [0, 0, { type: CellType.Number, value: 10 }],
        [1, 0, { type: CellType.Number, value: 20 }],
        [2, 0, { type: CellType.Number, value: 30 }],
        [0, 1, { type: CellType.Formula, formula: '=SUM(A1:A3)' }],
        [1, 1, { type: CellType.Formula, formula: '=COUNT(A1:A3)' }],
        [2, 1, { type: CellType.Formula, formula: '=SUM(B1:B2,COUNT(A1:A3))' }],
        [3, 1, { type: CellType.Formula, formula: '=SUM(A1:A3,COUNT(A1:A3),B1)' }],
      ]),
    });

    try {
      await waitForFormulaIdle(editor.commands);
      expect(formulaStatus(editor, 0, 1).result).toBe(60);
      expect(formulaStatus(editor, 1, 1).result).toBe(3);
      expect(formulaStatus(editor, 2, 1).result).toBe(66);
      expect(formulaStatus(editor, 3, 1).result).toBe(123);
      expect(formulaStatus(editor, 2, 1).dependencies).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 'range', start: [0, 1], end: [1, 1] }),
          expect.objectContaining({ kind: 'range', start: [0, 0], end: [2, 0] }),
        ]),
      );
    } finally {
      editor.destroy();
    }
  });

  it('evaluates Excel-style escaped double quotes in Node', async () => {
    const editor = createHeadlessEditor({
      sheetState: createSheetState([[0, 0, { type: CellType.Formula, formula: '="a""b"' }]], [1, 1]),
    });

    try {
      await waitForFormulaIdle(editor.commands);
      expect(formulaStatus(editor, 0, 0).result).toBe('a"b');
    } finally {
      editor.destroy();
    }
  });

  it('reports removed custom formulas as unknown in Node', async () => {
    const editor = createHeadlessEditor({
      sheetState: createSheetState([[0, 0, { type: CellType.Formula, formula: '=LAMBDA(x,x+1)(3)' }]], [1, 1]),
    });

    try {
      await waitForFormulaIdle(editor.commands);
      expect(formulaStatus(editor, 0, 0).result).toEqual({ kind: 'error', code: '#NAME?' });
    } finally {
      editor.destroy();
    }
  });

  it('evaluates scientific notation in Node', async () => {
    const editor = createHeadlessEditor({
      sheetState: createSheetState([[0, 0, { type: CellType.Formula, formula: '=NOT(-1e-12)' }]], [1, 1]),
    });

    try {
      await waitForFormulaIdle(editor.commands);
      expect(formulaStatus(editor, 0, 0).result).toBe(false);
    } finally {
      editor.destroy();
    }
  });

  it('returns DIV/0 for zero raised to a negative power in Node', async () => {
    const editor = createHeadlessEditor({
      sheetState: createSheetState([[0, 0, { type: CellType.Formula, formula: '=POWER(0,-1)' }]], [1, 1]),
    });

    try {
      await waitForFormulaIdle(editor.commands);
      const status = formulaStatus(editor, 0, 0);
      expect(status.result).toEqual({ kind: 'error', code: '#DIV/0!' });
      expect(status.errorCode).toBe('#DIV/0!');
    } finally {
      editor.destroy();
    }
  });

  it('counts zero-length text and truly blank cells with COUNTBLANK in Node', async () => {
    const editor = createHeadlessEditor({
      sheetState: createSheetState(
        [
          [0, 0, { type: CellType.Number, value: 0 }],
          [1, 0, { type: CellType.String, value: '' }],
          [0, 1, { type: CellType.Formula, formula: '=COUNTBLANK(A1:A3)' }],
        ],
        [3, 2],
      ),
    });

    try {
      await waitForFormulaIdle(editor.commands);
      const status = formulaStatus(editor, 0, 1);
      expect(status.result).toBe(2);
      expect(status.errorCode).toBeUndefined();
    } finally {
      editor.destroy();
    }
  });

  it('returns NAME for an undefined name passed to SHEET in Node', async () => {
    const editor = createHeadlessEditor({
      sheetState: createSheetState([[0, 0, { type: CellType.Formula, formula: '=SHEET(Hi_Temps)' }]], [1, 1]),
    });

    try {
      await waitForFormulaIdle(editor.commands);
      const status = formulaStatus(editor, 0, 0);
      expect(status.result).toEqual({ kind: 'error', code: '#NAME?' });
      expect(status.errorCode).toBe('#NAME?');
    } finally {
      editor.destroy();
    }
  });

  it('ignores text and truly blank cells when averaging a range in Node', async () => {
    const editor = createHeadlessEditor({
      sheetState: createSheetState(
        [
          [0, 0, { type: CellType.String, value: 'x' }],
          [999, 701, { type: CellType.Formula, formula: '=AVERAGE(A1:A2)' }],
        ],
        [1000, 702],
      ),
    });

    try {
      await waitForFormulaIdle(editor.commands);
      const status = formulaStatus(editor, 999, 701);
      expect(status.result).toEqual({ kind: 'error', code: '#DIV/0!' });
      expect(status.errorCode).toBe('#DIV/0!');
    } finally {
      editor.destroy();
    }
  });

  it('propagates formula errors through a headless SUM dependency', async () => {
    const editor = createHeadlessEditor({
      sheetState: createSheetState(
        [
          [0, 0, { type: CellType.Number, value: 10 }],
          [1, 0, { type: CellType.Number, value: 'bad' }],
          [0, 1, { type: CellType.Formula, formula: '=SUM(A1:A2)' }],
        ],
        [2, 2],
      ),
    });

    try {
      await waitForFormulaIdle(editor.commands);
      expect(formulaStatus(editor, 0, 1).errorCode).toBe('#VALUE!');
      expect(formulaStatus(editor, 0, 1).dirty).toBe(false);
    } finally {
      editor.destroy();
    }
  });

  it('evaluates a complex conditional, aggregate, and lookup chain in Node', async () => {
    const editor = createHeadlessEditor({
      sheetState: createSheetState(
        [
          [0, 0, { type: CellType.Number, value: 5 }],
          [1, 0, { type: CellType.Number, value: 15 }],
          [2, 0, { type: CellType.Number, value: 25 }],
          [3, 0, { type: CellType.Number, value: 35 }],
          [0, 1, { type: CellType.Number, value: 50 }],
          [1, 1, { type: CellType.Number, value: 150 }],
          [2, 1, { type: CellType.Number, value: 250 }],
          [3, 1, { type: CellType.Number, value: 350 }],
          [0, 2, { type: CellType.Formula, formula: '=AVERAGE(A1:A4)' }],
          [1, 2, { type: CellType.Formula, formula: '=SUMIF(A1:A4,">10",B1:B4)' }],
          [2, 2, { type: CellType.Formula, formula: '=IFERROR(VLOOKUP(25,A1:B4,2,FALSE),0)' }],
          [3, 2, { type: CellType.Formula, formula: '=IF(C2>0,C1+C3,1/0)' }],
        ],
        [4, 3],
      ),
    });

    try {
      await waitForFormulaIdle(editor.commands);
      expect(formulaStatus(editor, 0, 2).result).toBe(20);
      expect(formulaStatus(editor, 1, 2).result).toBe(750);
      expect(formulaStatus(editor, 2, 2).result).toBe(250);
      expect(formulaStatus(editor, 3, 2).result).toBe(270);
    } finally {
      editor.destroy();
    }
  });

  it('mounts and switches a workbook using Node-safe headless editors', async () => {
    const documentState = createWorkbookDocumentState<SheetDocumentState>({
      id: 'headless-book',
      sheets: [
        { id: 'sheet-1', name: 'Inputs' },
        { id: 'sheet-2', name: 'Summary' },
      ],
      sheetStates: {
        'sheet-1': createSheetState([[0, 0, { type: CellType.Number, value: 7 }]], [2, 2]),
        'sheet-2': createSheetState(
          [
            [0, 0, { type: CellType.Number, value: 2 }],
            [1, 0, { type: CellType.Number, value: 3 }],
            [0, 1, { type: CellType.Formula, formula: '=SUM(A1:A2)' }],
          ],
          [2, 2],
        ),
      },
    });

    const editor = createHeadlessWorkbookEditor({ documentState });
    try {
      expect(editor.sheets.getActiveId()).toBe('sheet-1');
      await waitForFormulaIdle(editor.sheets.getActiveEditor().commands);
      editor.commands.run(ActivateWorkbookSheetCommand, { sheetId: 'sheet-2' });
      await waitForFormulaIdle(editor.sheets.getActiveEditor().commands);
      expect(editor.sheets.getActiveId()).toBe('sheet-2');
      expect(formulaStatus(editor.sheets.getActiveEditor(), 0, 1).result).toBe(5);
      expect(editor.sheets.getEditor('sheet-1')).toBeNull();
    } finally {
      editor.destroy();
    }
  });

  it('accepts workbook configuration through createHeadlessEditor', () => {
    const documentState = createWorkbookDocumentState<SheetDocumentState>({
      id: 'overload-book',
      sheets: [{ id: 'sheet-1', name: 'Only sheet' }],
      sheetStates: { 'sheet-1': createSheetState([], [1, 1]) },
    });
    const editor = createHeadlessWorkbookEditor({ documentState }) as HeadlessWorkbookEditor;
    expect(editor.sheets.getActiveId()).toBe('sheet-1');
    editor.destroy();
  });
});

it('009-10 uses the live sheet name for both status and persistence after rename', async () => {
  const workbook = createHeadlessWorkbookEditor({
    plugins: [WorkbookFormulaPlugin],
    documentState: createWorkbookDocumentState<SheetDocumentState>({
      id: 'renamed',
      sheets: [{ id: 'source', name: 'Sheet1' }, { id: 'target', name: 'Sheet2' }],
      sheetStates: {
        source: createSheetState([[1, 0, { type: CellType.Number, value: 21 }]]),
        target: createSheetState([[0, 0, { type: CellType.Formula, formula: '=Sheet1!A2*2' }]]),
      },
    }),
  });
  try {
    await workbook.commands.run(ActivateWorkbookSheetCommand, { sheetId: 'target' });
    const editor = workbook.sheets.getActiveEditor();
    await waitForFormulaIdle(editor.commands);
    expect(formulaStatus(editor, 0, 0).formula).toBe('=Sheet1!A2*2');
    await workbook.commands.run(RenameWorkbookSheetCommand, { sheetId: 'source', name: 'Data' });
    await waitForFormulaIdle(editor.commands);
    const persisted = editor.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData.getItem(0, 0);
    expect(persisted?.formula).toBe('=Data!A2*2');
    expect(formulaStatus(editor, 0, 0)).toMatchObject({
      formula: persisted?.formula, result: 42, dependencies: [{ sheetName: 'Data', row: 1, col: 0 }],
    });
  } finally {
    workbook.destroy();
  }
});

async function referenceWorkbook(formula: string) {
  const workbook = createHeadlessWorkbookEditor({
    plugins: [WorkbookFormulaPlugin],
    documentState: createWorkbookDocumentState<SheetDocumentState>({
      id: 'bindings',
      sheets: [{ id: 'source', name: 'Sheet1' }, { id: 'target', name: 'Sheet2' }],
      sheetStates: {
        source: createSheetState([[0, 0, { type: CellType.Number, value: 3 }], [0, 1, { type: CellType.Number, value: 8 }]]),
        target: createSheetState([[0, 0, { type: CellType.Formula, formula }], [0, 2, { type: CellType.Formula, formula: '=A1*2' }]]),
      },
    }),
  });
  await workbook.commands.run(ActivateWorkbookSheetCommand, { sheetId: 'target' });
  const editor = workbook.sheets.getActiveEditor();
  await waitForFormulaIdle(editor.commands);
  return { workbook, editor };
}

it('BUG-1361 invalidates INDIRECT and its dependents on rename and undo', async () => {
  const { workbook, editor } = await referenceWorkbook('=INDIRECT("Sheet1!A1")');
  try {
    expect(formulaStatus(editor, 0, 0).result).toBe(3);
    await workbook.commands.run(RenameWorkbookSheetCommand, { sheetId: 'source', name: 'Data' });
    expect(formulaStatus(editor, 0, 0).errorCode).toBe('#REF!');
    expect(formulaStatus(editor, 0, 2).errorCode).toBe('#REF!');
    await workbook.commands.run(UndoWorkbookCommand, undefined);
    expect(formulaStatus(editor, 0, 2).result).toBe(6);
  } finally { workbook.destroy(); }
});

it('BUG-1362 SHEET and its downstream values track a reorder without a cell edit', async () => {
  const { workbook, editor } = await referenceWorkbook('=SHEET()');
  try {
    expect(formulaStatus(editor, 0, 0).result).toBe(2);
    await workbook.commands.run(MoveWorkbookSheetCommand, { sheetId: 'target', toIndex: 0 });
    expect(formulaStatus(editor, 0, 0).result).toBe(1);
    expect(formulaStatus(editor, 0, 2).result).toBe(2);
    await workbook.commands.run(UndoWorkbookCommand, undefined);
    expect(formulaStatus(editor, 0, 0).result).toBe(2);
  } finally { workbook.destroy(); }
});

it('BUG-1364 restores the current source after overwriting a renamed reference', async () => {
  const { workbook, editor } = await referenceWorkbook('=Sheet1!A1');
  try {
    await workbook.commands.run(RenameWorkbookSheetCommand, { sheetId: 'source', name: 'Data' });
    editor.commands.run(OpenCellEditorCommand, { row: 0, column: 0, replaceContent: true });
    editor.commands.run(HandleDocumentInputCommand, { kind: 'text', text: 'X' });
    editor.commands.run(CommitCellEditCommand, undefined);
    editor.commands.run(UndoSheetCommand, undefined);
    await waitForFormulaIdle(editor.commands);
    expect(formulaStatus(editor, 0, 0)).toMatchObject({ formula: '=Data!A1', result: 3 });
  } finally { workbook.destroy(); }
});

it('BUG-1365 copying a renamed reference translates the current source', async () => {
  const { workbook, editor } = await referenceWorkbook('=Sheet1!A1');
  try {
    await workbook.commands.run(RenameWorkbookSheetCommand, { sheetId: 'source', name: 'Data' });
    const { payload } = editor.commands.run(CopyRangeCommand, { range: { start: [0, 0], end: [0, 0] } });
    editor.commands.run(PasteRangeCommand, { payload, target: [0, 1] });
    await waitForFormulaIdle(editor.commands);
    expect(formulaStatus(editor, 0, 1)).toMatchObject({ formula: '=Data!B1', result: 8 });
  } finally { workbook.destroy(); }
});
