/**
 * Portable cell-format values and formatting contracts.
 *
 * @packageDocumentation
 */

export {
  DefaultSpreadsheetFormatLocale,
  type ExcelDateParts,
  type SpreadsheetErrorValue,
  type SpreadsheetFormatLocale,
  type SpreadsheetFormatDisplay,
  type SpreadsheetFormatValue,
  type SpreadsheetTextValue,
} from './types/SpreadsheetFormatTypes';
export {
  excelDatePartsFromSerial,
  excelSerialFromDateParts,
  excelSerialToUnixMillis,
  unixMillisToExcelSerial,
  EXCEL_1904_SERIAL_OFFSET,
  LAST_EXCEL_DATE_SERIAL,
} from './dateTime/spreadsheetDateSerial';
export { formatExcelDateTime } from './dateTime/formatExcelDateTime';
export { formatExcelText } from './formatCode/formatExcelText';
export { formatExcelDisplay } from './formatCode/formatExcelDisplay';
export { inspectExcelCellFormat, type ExcelCellFormatInfo } from './formatCode/inspectExcelCellFormat';
export { formatSpreadsheetNumber } from './formatCode/formatSpreadsheetNumber';
export { formatDollar } from './fixed/formatDollar';
export { formatFixed } from './fixed/formatFixed';
export { parseNumberValue, parseSpreadsheetNumericLiteral } from './parse/parseNumberValue';
