import { type ExcelDateParts } from '../types/SpreadsheetFormatTypes';

const DAY_MS = 86_400_000;
const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 31);
const EXCEL_1904_EPOCH_UTC = Date.UTC(1904, 0, 1);
const EXCEL_LEAP_BUG_CUTOFF = Date.UTC(1900, 2, 1);

/** Difference between the Excel date systems for dates on or after 1904-01-01. */
export const EXCEL_1904_SERIAL_OFFSET = 1462;

/** Last whole-day serial representable in the 1900 date system. */
export const LAST_EXCEL_DATE_SERIAL = 2_958_465;

/** Converts UTC Unix milliseconds to an Excel serial, including the time fraction. */
export function unixMillisToExcelSerial(epochMs: number, use1904 = false): number {
  if (use1904) return (epochMs - EXCEL_1904_EPOCH_UTC) / DAY_MS;
  const elapsedDays = (epochMs - EXCEL_EPOCH_UTC) / DAY_MS;
  return elapsedDays + (epochMs >= EXCEL_LEAP_BUG_CUTOFF ? 1 : 0);
}

/** Converts a real Excel date to UTC Unix milliseconds, returning null for the phantom day. */
export function excelSerialToUnixMillis(serial: number, use1904 = false): number | null {
  if (!Number.isFinite(serial)) return null;
  if (use1904) return EXCEL_1904_EPOCH_UTC + serial * DAY_MS;
  if (Math.floor(serial) === 60) return null;
  return EXCEL_EPOCH_UTC + (serial >= 61 ? serial - 1 : serial) * DAY_MS;
}

/** Converts calendar parts to a serial. Out-of-range months and days roll over. */
export function excelSerialFromDateParts(year: number, month: number, day: number, use1904 = false): number | null {
  if (!Number.isInteger(year) || year < 0 || year > 9999) return null;
  if (!use1904 && year === 1900 && month === 2 && day === 29) return 60;

  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  const normalizedYear = date.getUTCFullYear();
  if (!Number.isFinite(normalizedYear) || normalizedYear < 0 || normalizedYear > 9999) return null;
  return unixMillisToExcelSerial(date.getTime(), use1904);
}

/** Reads the date portion of an Excel serial, including the synthetic 1900 leap day. */
export function excelDatePartsFromSerial(serial: number, use1904 = false): ExcelDateParts | null {
  const lastDay = LAST_EXCEL_DATE_SERIAL - (use1904 ? EXCEL_1904_SERIAL_OFFSET : 0);
  if (!Number.isFinite(serial) || serial < 0 || serial >= lastDay + 1) return null;
  const dateSerial = Math.floor(serial);
  if (!use1904 && dateSerial === 0) return { year: 1900, month: 1, day: 0 };
  if (!use1904 && dateSerial === 60) return { year: 1900, month: 2, day: 29, phantomLeapDay: true };
  const epochMs = excelSerialToUnixMillis(dateSerial, use1904)!;
  const date = new Date(epochMs);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}
