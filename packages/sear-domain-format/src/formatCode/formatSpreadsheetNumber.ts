import { DefaultSpreadsheetFormatLocale, type SpreadsheetFormatLocale } from '../types/SpreadsheetFormatTypes';
import { formatExcelText } from './formatExcelText';

export function formatSpreadsheetNumber(
  value: number,
  code: string,
  locale: SpreadsheetFormatLocale = DefaultSpreadsheetFormatLocale,
): string | null {
  const result = formatExcelText(value, code, locale);
  if (typeof result === 'string') return result;
  // Keep a finite value observable when a format cannot render it (for
  // example, a date serial beyond the supported calendar range). Hosts may
  // replace this text with their own overflow marker such as #####.
  return Number.isFinite(value) ? String(value) : null;
}
