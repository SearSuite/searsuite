/** @jest-environment node */

import { createHeadlessEditor } from '../src';
import { createEmptySheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import {
  SetDataValidationRuleCommand, ClearDataValidationRulesCommand, ReadDataValidationRulesQuery,
} from '@searsuite/sear-plugin-data-validation';
import { UndoSheetCommand, RedoSheetCommand } from '@searsuite/sear-plugin-history';

const area = (column: number, last = column) => ({
  anchor: [0, column] as [number, number], focus: [0, last] as [number, number],
});
const dropdown = { inputPolicy: 'reject', condition: { kind: 'dropdown', options: [{ label: 'A' }, { label: 'B' }] } } as const;
const multiple = { ...area(0), additionalRanges: [area(2)], rule: dropdown };
const editorForRules = () => createHeadlessEditor({ sheetState: createEmptySheetDocumentState(4, 5) });

it('BUG-1403 and BUG-1404 preserve the original id and commit all areas in a single history entry', () => {
  const editor = editorForRules();
  try {
    const rules = () => editor.queries.run(ReadDataValidationRulesQuery, undefined);
    editor.commands.run(SetDataValidationRuleCommand, { ...area(0), rule: dropdown, id: 'original' });
    editor.commands.run(SetDataValidationRuleCommand, { ...multiple, id: 'original' });
    const after = rules();
    expect(after).toHaveLength(2);
    expect(after[0].rule.id).toBe('original');
    expect(after[1].rule.id).not.toBe('original');
    editor.commands.run(UndoSheetCommand, undefined);
    expect(rules()).toHaveLength(1);
    editor.commands.run(RedoSheetCommand, undefined);
    expect(rules()).toEqual(after);
  } finally {
    editor.destroy();
  }
});

it('BUG-1405 refuses all areas if the last one has a conflicting rule', () => {
  const editor = editorForRules();
  try {
    editor.commands.run(SetDataValidationRuleCommand, {
      ...area(2), rule: { inputPolicy: 'reject', condition: { kind: 'rating' } },
    });
    expect(() => editor.commands.run(SetDataValidationRuleCommand, multiple)).toThrow(/Overlapping/);
    expect(editor.queries.run(ReadDataValidationRulesQuery, undefined).map(item => item.column)).toEqual([2]);
  } finally {
    editor.destroy();
  }
});

it('BUG-1407 subtracts all selected areas without clearing the gap', () => {
  const editor = editorForRules();
  try {
    editor.commands.run(SetDataValidationRuleCommand, { ...area(0, 2), rule: dropdown });
    const selection = { range: area(0), additionalRanges: [area(2)] };
    editor.commands.run(ClearDataValidationRulesCommand, selection);
    const rules = editor.queries.run(ReadDataValidationRulesQuery, undefined);
    expect(rules.map(({ column, rule }) => [column, rule.endColumn])).toEqual([[1, 1]]);
    editor.commands.run(UndoSheetCommand, undefined);
    expect(editor.queries.run(ReadDataValidationRulesQuery, undefined)[0].rule.endColumn).toBe(2);
  } finally {
    editor.destroy();
  }
});
