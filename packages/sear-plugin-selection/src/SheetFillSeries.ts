import { CellType, type CellMatrixElement } from '@searsuite/sear-domain-cell-types';

export interface SheetFillSeries {
  valueAt(index: number): number | string;
}

/** Infers a constant-step series from one row or column of persisted cells. */
export function inferSheetFillSeries(source: readonly (CellMatrixElement | null)[], singleStep?: number): SheetFillSeries | null {
  if (source.length === 1 && Number.isFinite(singleStep) &&
      source[0]?.type === CellType.Number && typeof source[0].value === 'number') {
    const first = source[0].value;
    return { valueAt: (index) => first + index * singleStep! };
  }
  if (source.length === 0) return null;
  if (source.length >= 2 && source.every((cell) => cell?.type === CellType.Number && typeof cell.value === 'number' && Number.isFinite(cell.value))) {
    const first = source[0]!.value as number;
    const step = (source[1]!.value as number) - first;
    if (source.every((cell, index) => cell!.value === first + index * step)) {
      return { valueAt: (index) => first + index * step };
    }
    return null;
  }

  if (!source.every((cell) => cell?.type === CellType.String && typeof cell.value === 'string')) return null;
  const values = source.map((cell) => cell!.value as string);
  const names = [
    ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  ];
  for (const list of names) {
    const indices = values.map((value) => list.findIndex((name) => name.toLowerCase() === value.toLowerCase()));
    if (indices.some((index) => index < 0)) continue;
    const first = indices[0]!;
    const step = indices.length > 1 ? (indices[1]! - first + list.length) % list.length : 1;
    if (!indices.every((value, index) => value === (first + index * step) % list.length)) continue;
    return { valueAt(index) {
      const value = list[((first + index * step) % list.length + list.length) % list.length]!;
      return values[0] === values[0]!.toLowerCase() ? value.toLowerCase()
        : values[0] === values[0]!.toUpperCase() ? value.toUpperCase() : value;
    } };
  }
  const parts = source.map((cell) => /^(.*?)(\d+)$/.exec(cell!.value as string));
  if (parts.some((part) => !part || !part[1])) return null;
  const prefix = parts[0]![1];
  const width = parts[0]![2].length;
  if (!parts.every((part) => part![1] === prefix && part![2].length === width)) return null;
  const first = Number(parts[0]![2]);
  const step = parts.length > 1 ? Number(parts[1]![2]) - first : 1;
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(step) ||
      !parts.every((part, index) => Number(part![2]) === first + index * step)) return null;
  return {
    valueAt(index) {
      const value = first + index * step;
      return Number.isSafeInteger(value) && value >= 0
        ? `${prefix}${String(value).padStart(width, '0')}`
        : `${prefix}${value}`;
    },
  };
}
