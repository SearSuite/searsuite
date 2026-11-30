import {
  excelDatePartsFromSerial,
  excelSerialFromDateParts,
  excelSerialToUnixMillis,
  LAST_EXCEL_DATE_SERIAL,
  unixMillisToExcelSerial,
} from '../src';

describe('spreadsheet date serials', () => {
  it('preserves the 1900 leap-day boundary and fractional times', () => {
    expect(unixMillisToExcelSerial(Date.UTC(1900, 1, 28, 12))).toBe(59.5);
    expect(unixMillisToExcelSerial(Date.UTC(1900, 2, 1, 12))).toBe(61.5);
    expect(excelSerialFromDateParts(1900, 2, 29)).toBe(60);
    expect(excelDatePartsFromSerial(60.5)).toEqual({ year: 1900, month: 2, day: 29, phantomLeapDay: true });
    expect(excelSerialToUnixMillis(60.5)).toBeNull();
    expect(excelSerialToUnixMillis(61.5)).toBe(Date.UTC(1900, 2, 1, 12));
  });

  it('uses a real epoch in the 1904 system', () => {
    expect(excelDatePartsFromSerial(0.5, true)).toEqual({ year: 1904, month: 1, day: 1 });
    expect(excelSerialFromDateParts(1904, 2, 29, true)).toBe(59);
    expect(excelSerialToUnixMillis(0.5, true)).toBe(Date.UTC(1904, 0, 1, 12));
  });

  it('accepts fractional times on the last representable date', () => {
    expect(excelDatePartsFromSerial(LAST_EXCEL_DATE_SERIAL + 0.75)).toEqual({ year: 9999, month: 12, day: 31 });
    expect(excelDatePartsFromSerial(LAST_EXCEL_DATE_SERIAL + 1)).toBeNull();
  });
});
