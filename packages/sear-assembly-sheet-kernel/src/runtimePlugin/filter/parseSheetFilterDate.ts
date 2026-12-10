import { FormulaDateSystem, type IFormulaDateSystemProvider } from '@searsuite/sear-domain-formula-engine';

import { unixMillisToExcelSerial } from '@searsuite/sear-domain-format';

/** Converts ISO date input to the workbook's Excel serial system. */
export function parseSheetFilterDate(value: unknown, dateSystem: IFormulaDateSystemProvider): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.floor(value) : null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) return null;
  return unixMillisToExcelSerial(timestamp, dateSystem.getDateSystem() === FormulaDateSystem.Excel1904);
}
