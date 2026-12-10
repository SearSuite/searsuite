import { parseCellRef, toCellRef } from '../src';

describe('CellRef', () => {
  describe('parseCellRef', () => {
    it('parses A1', () => {
      const result = parseCellRef('A1');
      expect(result).toEqual({ row: 0, col: 0, absRow: false, absCol: false });
    });

    it('parses $A$1 (absolute reference)', () => {
      const result = parseCellRef('$A$1');
      expect(result).toEqual({ row: 0, col: 0, absRow: true, absCol: true });
    });

    it('parses AA10', () => {
      const result = parseCellRef('AA10');
      expect(result).toEqual({ row: 9, col: 26, absRow: false, absCol: false });
    });

    it('parses A$1 (mixed: absolute row)', () => {
      const result = parseCellRef('A$1');
      expect(result).toEqual({ row: 0, col: 0, absRow: true, absCol: false });
    });

    it('parses $B2 (mixed: absolute col)', () => {
      const result = parseCellRef('$B2');
      expect(result).toEqual({ row: 1, col: 1, absRow: false, absCol: true });
    });

    it('parses Z1', () => {
      const result = parseCellRef('Z1');
      expect(result).toEqual({ row: 0, col: 25, absRow: false, absCol: false });
    });

    it('parses lowercase a1', () => {
      const result = parseCellRef('a1');
      expect(result).toEqual({ row: 0, col: 0, absRow: false, absCol: false });
    });
  });

  describe('toCellRef', () => {
    it('converts (0,0) to A1', () => {
      expect(toCellRef(0, 0)).toBe('A1');
    });

    it('converts (9,26) to AA10', () => {
      expect(toCellRef(9, 26)).toBe('AA10');
    });

    it('converts (0,25) to Z1', () => {
      expect(toCellRef(0, 25)).toBe('Z1');
    });

    it('includes absolute markers', () => {
      expect(toCellRef(0, 0, true, true)).toBe('$A$1');
      expect(toCellRef(0, 0, true, false)).toBe('A$1');
      expect(toCellRef(0, 0, false, true)).toBe('$A1');
    });

    it('round-trips with parseCellRef', () => {
      const refs = ['A1', 'Z1', 'AA10', '$B$2', 'A$1', '$C3'];
      for (const ref of refs) {
        const parsed = parseCellRef(ref)!;
        const rebuilt = toCellRef(parsed.row, parsed.col, parsed.absRow, parsed.absCol);
        expect(rebuilt).toBe(ref);
      }
    });
  });
});
