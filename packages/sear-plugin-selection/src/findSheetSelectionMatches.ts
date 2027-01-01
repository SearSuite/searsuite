import { CellType } from '@searsuite/sear-domain-cell-types';

type Cell = { readonly type?: unknown } | null | undefined;
type Point = readonly [number, number];
type Range = { readonly anchor: Point; readonly focus: Point };

/** Search the union of explicitly selected areas. Only a lone cell implies the used sheet. */
export function findSheetSelectionMatches(
  kind: 'blanks' | 'formulas' | 'constants',
  selection: Range | readonly Range[],
  data: {
    getItem(row: number, column: number): Cell;
    forEachStored(visit: (value: Cell, row: number, column: number) => void): void;
  },
  occupied: (row: number, column: number) => boolean,
): [number, number][] | string {
  const ranges = ('anchor' in selection ? [selection] : selection).map(({ anchor, focus }) => ({
    top: Math.min(anchor[0], focus[0]), bottom: Math.max(anchor[0], focus[0]),
    left: Math.min(anchor[1], focus[1]), right: Math.max(anchor[1], focus[1]),
  }));
  const single = ranges.length === 1 && ranges[0].top === ranges[0].bottom && ranges[0].left === ranges[0].right;
  const points: [number, number][] = [];
  if (kind === 'blanks') {
    if (single) {
      const extent = { top: Infinity, left: Infinity, bottom: -1, right: -1 };
      data.forEachStored((value, row, column) => {
        if (!value || value.type === CellType.Empty) return;
        extent.top = Math.min(extent.top, row);
        extent.left = Math.min(extent.left, column);
        extent.bottom = Math.max(extent.bottom, row);
        extent.right = Math.max(extent.right, column);
      });
      if (extent.bottom < 0) return 'No matching cells found.';
      ranges[0] = extent;
    }
    const seen = new Set<string>();
    for (const { top, bottom, left, right } of ranges) {
      if ((bottom - top + 1) * (right - left + 1) > 10_000)
        return 'The blank-cell search range is too large. Select a smaller range.';
      for (let row = top; row <= bottom; row++) {
        for (let column = left; column <= right; column++) {
          const id = row + ',' + column;
          if (seen.has(id)) continue;
          seen.add(id);
          if (seen.size > 10_000) return 'The blank-cell search range is too large. Select a smaller range.';
          const cell = data.getItem(row, column);
          if ((!cell || cell.type === CellType.Empty) && !occupied(row, column)) points.push([row, column]);
        }
      }
    }
  } else {
    data.forEachStored((value, row, column) => {
      if (points.length > 2_000 || !value || value.type === CellType.Empty) return;
      if (!single && !ranges.some(({ top, bottom, left, right }) =>
        row >= top && row <= bottom && column >= left && column <= right)) return;
      if ((kind === 'formulas') === (value.type === CellType.Formula)) points.push([row, column]);
    });
  }
  if (!points.length) return 'No matching cells found.';
  if (points.length > 2_000) return 'Too many matches. Narrow the sheet range.';
  return points;
}
