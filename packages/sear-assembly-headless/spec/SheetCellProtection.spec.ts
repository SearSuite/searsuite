/** @jest-environment node */

import { InsertRowCommand } from '@searsuite/sear-assembly-commands';
import { ExportSheetStateCommand } from '@searsuite/sear-assembly-sheet-kernel';
import {
  createEmptySheetDocumentState,
  deserializeSheetDocumentState,
  serializeSheetDocumentState,
} from '@searsuite/sear-assembly-sheet-state';
import { ReadRangeCellProtectionQuery, SetRangeCellProtectionCommand } from '@searsuite/sear-plugin-cell-format';
import { RedoSheetCommand, UndoSheetCommand } from '@searsuite/sear-plugin-history';
import { createHeadlessEditor } from '../src';

it('BUGS-88 saves cell protection settings and keeps them with the cell on structural edits', () => {
  const formula = { type: 'formula', formula: '=1+2' } as const;
  const state = createEmptySheetDocumentState(3, 3);
  state.sheetData.addItem(0, 0, formula);
  const editor = createHeadlessEditor({ sheetState: state });
  const one = { anchor: [0, 0], focus: [0, 0] } as const;
  const both = { anchor: [0, 0], focus: [0, 1] } as const;
  const shifted = { anchor: [1, 0], focus: [1, 0] } as const;
  const savedState = () => editor.commands.run(ExportSheetStateCommand, undefined).sheetState;
  const read = (range: typeof one | typeof both | typeof shifted) => editor.queries.run(ReadRangeCellProtectionQuery, [range]);
  try {
    expect(serializeSheetDocumentState(savedState()).modules.map(({ key }) => key)).not.toContain('sheet.cellProtections');
    expect(read(both)).toEqual({ locked: true, hidden: false });
    editor.commands.run(SetRangeCellProtectionCommand, { ranges: [one], protection: { hidden: true } });
    expect(read(both)).toEqual({ locked: true, hidden: null });
    expect(() => editor.commands.run(SetRangeCellProtectionCommand, {
      ranges: [both, { anchor: [6, 0], focus: [6, 0] }], protection: { locked: false },
    })).toThrow();
    expect(read(both)).toEqual({ locked: true, hidden: null });

    editor.commands.run(SetRangeCellProtectionCommand, { ranges: [both], protection: { locked: false } });
    expect(read(both)).toEqual({ locked: false, hidden: null });
    editor.commands.run(UndoSheetCommand, undefined);
    expect(read(one)).toEqual({ locked: true, hidden: true });
    editor.commands.run(RedoSheetCommand, undefined);
    expect(read(one)).toEqual({ locked: false, hidden: true });

    editor.commands.run(InsertRowCommand, { index: 0, count: 1 });
    expect(read(one)).toEqual({ locked: true, hidden: false });
    expect(read(shifted)).toEqual({ locked: false, hidden: true });
    const file = JSON.parse(JSON.stringify(serializeSheetDocumentState(savedState())));
    const restored = createHeadlessEditor({ sheetState: deserializeSheetDocumentState(file) });
    try {
      expect(restored.queries.run(ReadRangeCellProtectionQuery, [shifted])).toEqual({ locked: false, hidden: true });
      expect(restored.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData.getItem(1, 0)).toEqual(formula);
    } finally {
      restored.destroy();
    }

    editor.commands.run(SetRangeCellProtectionCommand, { ranges: [{ ...both, anchor: [1, 0], focus: [1, 1] }],
      protection: { locked: true, hidden: false },
    });
    expect(serializeSheetDocumentState(savedState()).modules.map(({ key }) => key)).not.toContain('sheet.cellProtections');
  } finally {
    editor.destroy();
  }
});
