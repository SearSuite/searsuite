import { waitForFormulaIdle } from '@searsuite/sear-plugin-formula';
import { SheetRuntimeCapability } from '@searsuite/sear-assembly-commands';
import { SheetFormulaBarObservation } from '@searsuite/sear-plugin-cell-editor';
import { SelectRangeCommand } from '@searsuite/sear-plugin-selection';
import { HideSheetRowsCommand, UnhideSheetRowsCommand } from '@searsuite/sear-plugin-resize';
import { UndoSheetCommand, RedoSheetCommand } from '@searsuite/sear-plugin-history';
import { createSheetEditorHarness } from './support/SheetEditorHarness';

it('BUG-1380 keeps a numeric formula operand separate from the localized editing text', () => {
  const h = createSheetEditorHarness(state => {
    state.sheetData.addItem(0, 0, { type: 'number', value: 46387 });
    state.cellFormats.addItem(0, 0, { kind: 'date' });
  });
  try {
    h.editor.commands.run(SelectRangeCommand, { anchor: [0, 0], focus: [0, 0] });
    expect(h.editor.observations.getSnapshot(SheetFormulaBarObservation)).toMatchObject({
      text: '2026/12/31', numericValue: 46387,
    });
  } finally {
    h.editor.destroy();
  }
});

it('BUG-1379 includes only manually visible rows in visibility-sensitive totals through undo and redo', async () => {
  const h = createSheetEditorHarness(state => {
    state.sheetData.addItem(1, 0, { type: 'number', value: 2 });
    state.sheetData.addItem(2, 0, { type: 'number', value: 3 });
    ['=SUBTOTAL(109,A2:A3)', '=SUBTOTAL(9,A2:A3)', '=AGGREGATE(9,5,A2:A3)', '=B1*2'].forEach((value, index) =>
      state.sheetData.addItem(0, index + 1, { type: 'formula', formula: value }));
  });
  try {
    const results = h.editor.services.require(SheetRuntimeCapability.Formula).results;
    const read = async () => {
      await waitForFormulaIdle(h.editor.commands);
      return [1, 2, 3, 4].map(col => results.getFormulaResult(0, col));
    };
    expect(await read()).toEqual([5, 5, 5, 10]);
    h.editor.commands.run(HideSheetRowsCommand, { index: 1 });
    expect(await read()).toEqual([3, 5, 3, 6]);
    h.editor.commands.run(UndoSheetCommand, undefined);
    expect(await read()).toEqual([5, 5, 5, 10]);
    h.editor.commands.run(RedoSheetCommand, undefined);
    expect(await read()).toEqual([3, 5, 3, 6]);
    h.editor.commands.run(UnhideSheetRowsCommand, { index: 1 });
    expect(await read()).toEqual([5, 5, 5, 10]);
  } finally {
    h.editor.destroy();
  }
});
