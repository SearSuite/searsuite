import { CellBorderMatrix, SheetBorderLineStyle } from '@searsuite/sear-plugin-cell-border';
import { projectGridBorderLines } from '../src/sheet/border/projectGridBorderLines';

describe('projectGridBorderLines', () => {
  it('hides merged interiors and chooses one stroke for a shared edge', () => {
    const matrix = new CellBorderMatrix(undefined, [1, 3]);
    const narrow = { color: '#222222', style: SheetBorderLineStyle.Thin };
    const dotted = { color: '#cc2244', style: SheetBorderLineStyle.Dotted };
    matrix.setItem(0, 0, { top: narrow, right: narrow });
    matrix.setItem(0, 1, { left: narrow, right: narrow });
    matrix.setItem(0, 2, { left: dotted });

    const lines = projectGridBorderLines(matrix, { startRow: 0, endRow: 0, startCol: 0, endCol: 2 },
      (_row, column) => ({ x: column * 15, y: 4, width: 15, height: 10 }),
      (_row, column) => column < 2 ? [[0, 0], [0, 1]] : undefined);

    expect(lines).toEqual([
      { key: 'h:0:0', line: { x1: 0, y1: 4, x2: 15, y2: 4 }, stroke: narrow },
      { key: 'v:0:2', line: { x1: 30, y1: 4, x2: 30, y2: 14 }, stroke: dotted },
    ]);
  });
});
