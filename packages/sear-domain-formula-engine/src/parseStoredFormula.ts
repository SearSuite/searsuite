import { SearError } from '@searsuite/sear-foundation-error';
import { type FormulaAST } from './FormulaAST';
import { FormulaErrorCode } from './FormulaErrorCode';
import { FormulaNodeKind } from './FormulaNodeKind';
import { type IFormulaParser } from './IFormulaParser';

/**
 * A persisted formula can outlive its parser or arrive from an external file.
 * Keep the original text in the document and use an inert error node in derived
 * indexes. Interactive entry and validation continue to use strict parsing.
 */
export function parseStoredFormula(
  parser: IFormulaParser,
  source: string,
  report?: (error: SearError) => void,
): FormulaAST {
  try {
    return parser.parse(source);
  } catch (error) {
    if (!(error instanceof SearError)) throw error;
    report?.(error);
    return { kind: FormulaNodeKind.Error, code: FormulaErrorCode.Value };
  }
}
