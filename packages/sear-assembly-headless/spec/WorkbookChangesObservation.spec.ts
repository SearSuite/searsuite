/** @jest-environment node */

import { createHeadlessWorkbookEditor } from '../src';
import { createEmptySheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import {
  ActivateWorkbookSheetCommand,
  RenameWorkbookSheetCommand,
  UndoWorkbookCommand,
  RedoWorkbookCommand,
  WorkbookChangesObservation,
  type WorkbookChangesEvent,
} from '@searsuite/sear-assembly-workbook-kernel';
import {
  OpenCellEditorCommand,
  HandleDocumentInputCommand,
  CommitCellEditCommand,
} from '@searsuite/sear-plugin-cell-editor';
import { TextInputKind } from '@searsuite/sear-domain-commands';
import { SelectRangeCommand } from '@searsuite/sear-plugin-selection';
import { SetRangeTextWrapCommand } from '@searsuite/sear-plugin-cell-format';

function createWorkbook() {
  return createHeadlessWorkbookEditor({
    documentState: {
      id: 'test',
      sheets: [
        { id: 'a', name: 'First' },
        { id: 'b', name: 'Second' },
      ],
      sheetStates: { a: createEmptySheetDocumentState(4, 4), b: createEmptySheetDocumentState(4, 4) },
    },
  });
}

it('delivers ordered document commits across tabs, structural undo and failed commands', () => {
  const workbook = createWorkbook();
  const events: WorkbookChangesEvent[] = [];
  try {
    const stop = workbook.observations.subscribe(WorkbookChangesObservation, (event) => events.push(event));
    const sheet = workbook.sheets.getActiveEditor();
    sheet.commands.run(SelectRangeCommand, { anchor: [0, 0], focus: [0, 0] });
    sheet.commands.run(OpenCellEditorCommand, { row: 0, column: 0 });
    sheet.commands.run(HandleDocumentInputCommand, { kind: TextInputKind.Text, text: '42' });
    expect(events).toHaveLength(0);
    sheet.commands.run(CommitCellEditCommand, undefined);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      scope: 'sheet',
      sheetId: 'a',
      changes: expect.arrayContaining([
        expect.objectContaining({
          modules: ['sheet.data'],
          detail: expect.objectContaining({
            family: 'sear.matrix',
            batches: [[{ p: [0, 0], uc: { prev: null, value: { type: 'number', value: 42 } } }]],
          }),
        }),
      ]),
    });
    workbook.commands.run(ActivateWorkbookSheetCommand, { sheetId: 'b' });
    expect(events).toHaveLength(1);
    workbook.sheets.getActiveEditor().commands.run(SetRangeTextWrapCommand, {
      ranges: [
        { anchor: [0, 0], focus: [1, 1], wrap: true },
        { anchor: [3, 3], focus: [3, 3], wrap: true },
      ],
    });
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({
      scope: 'sheet',
      sheetId: 'b',
      changes: expect.arrayContaining([
        expect.objectContaining({
          modules: ['sheet.cellTextStyles'],
          detail: expect.objectContaining({
            batches: [
              expect.arrayContaining([
                expect.objectContaining({ p: [3, 3], uc: expect.objectContaining({ value: { wrap: true } }) }),
              ]),
            ],
          }),
        }),
      ]),
    });
    workbook.commands.run(RenameWorkbookSheetCommand, { sheetId: 'b', name: 'Interview' });
    expect(events[2]).toMatchObject({
      scope: 'workbook',
      transactionId: 'workbook.renameSheet',
      beforeSheets: expect.arrayContaining([{ id: 'b', name: 'Second' }]),
      afterSheets: expect.arrayContaining([{ id: 'b', name: 'Interview' }]),
    });
    workbook.commands.run(UndoWorkbookCommand, undefined);
    expect(events[3]).toMatchObject({ scope: 'workbook', historyAction: 'undo' });
    workbook.commands.run(RedoWorkbookCommand, undefined);
    expect(events[4]).toMatchObject({ scope: 'workbook', historyAction: 'redo' });
    expect(() => workbook.commands.run(RenameWorkbookSheetCommand, { sheetId: 'missing', name: 'Broken' })).toThrow();
    expect(events.map((event) => event.sequence)).toEqual([1, 2, 3, 4, 5]);
    stop();
    workbook.commands.run(RenameWorkbookSheetCommand, { sheetId: 'a', name: 'Done' });
    expect(events).toHaveLength(5);
  } finally {
    workbook.destroy();
  }
});

it('delivers nested commands to concurrent listeners in commit order', () => {
  const workbook = createWorkbook();
  try {
    const stop = workbook.observations.subscribe(WorkbookChangesObservation, (event) => {
      if (event.sequence === 1) workbook.commands.run(UndoWorkbookCommand, undefined);
    });
    const events: WorkbookChangesEvent[] = [];
    workbook.observations.subscribe(WorkbookChangesObservation, (event) => events.push(event));
    workbook.commands.run(RenameWorkbookSheetCommand, { sheetId: 'a', name: 'Changed' });
    expect(events.map((event) => event.sequence)).toEqual([1, 2]);
    expect(events[1]).toMatchObject({
      scope: 'workbook',
      historyAction: 'undo',
      afterSheets: expect.arrayContaining([{ id: 'a', name: 'First' }]),
    });
    stop();
    workbook.commands.run(RedoWorkbookCommand, undefined);
    expect(events[2]).toMatchObject({ sequence: 3, scope: 'workbook', historyAction: 'redo' });
  } finally {
    workbook.destroy();
  }
});
