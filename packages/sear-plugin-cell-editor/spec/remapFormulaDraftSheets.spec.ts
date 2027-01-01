import { remapFormulaDraftSheets } from '../src/formulaAssist/remapFormulaDraftSheets';

describe('remapFormulaDraftSheets', () => {
  it('rebinds unfinished expressions, respecting string literals, selection and auto-close positions', () => {
    const text = '=SUM(Old!A1,"Old!A1",\'Old\'!B1+)';
    const next = "=SUM('O''Brien'!A1,\"Old!A1\",'O''Brien'!B1+)";
    const draft = { text, cell: [1, 1] as [number, number], selectionStart: text.indexOf('B1'),
      selectionEnd: text.length - 1, autoClosingParentheses: [text.length - 1] };
    expect(remapFormulaDraftSheets(draft, name => name === 'Old' ? "O'Brien" : undefined)).toEqual({
      ...draft, text: next, selectionStart: next.indexOf('B1'), selectionEnd: next.length - 1,
      autoClosingParentheses: [next.length - 1],
    });
  });
});
