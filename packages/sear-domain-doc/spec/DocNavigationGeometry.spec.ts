import { docPointToCursor, type LayoutLine, type LayoutSnapshot } from '../src';

function fragment(path: number[], x: number, text: string): LayoutLine {
  return {
    textNodePath: path,
    charStartOffset: 0,
    x,
    y: 20,
    height: 16,
    fontAscent: 12,
    chars: [...text].map((char) => ({ char, width: 10, height: 16, fontAscent: 12 })),
  };
}

function snapshot(lines: LayoutLine[], top = 0): LayoutSnapshot {
  return {
    lines,
    blocks: [
      {
        rect: { y: top },
        boxes: [
          { x: 0, y: 0, width: 100, height: 80, contentPath: [0, 0, 0] },
          { x: 100, y: 0, width: 100, height: 80, contentPath: [0, 0, 1] },
        ],
      },
    ],
  };
}

describe('container pointer navigation', () => {
  it('keeps cell padding, trailing blanks and tall-row blanks inside the clicked cell', () => {
    const left = fragment([0, 0, 0, 0, 0], 8, 'AB');
    const right = fragment([0, 0, 1, 0, 0], 108, 'C');
    const layout = snapshot([left, right]);
    expect(docPointToCursor(95, 20, layout)).toEqual({ path: left.textNodePath, offset: 2 });
    expect(docPointToCursor(95, 75, layout)).toEqual({ path: left.textNodePath, offset: 2 });
    expect(docPointToCursor(100, 20, layout)).toEqual({ path: right.textNodePath, offset: 0 });
    expect(docPointToCursor(199, 75, layout)).toEqual({ path: right.textNodePath, offset: 1 });
  });

  it('retains inline fragment selection and resolves an empty neighboring cell', () => {
    const first = fragment([0, 0, 0, 0, 0], 8, 'A');
    const second = fragment([0, 0, 0, 0, 1], 18, 'B');
    const empty = fragment([0, 0, 1, 0, 0], 108, '');
    const layout = snapshot([first, second, empty]);
    expect(docPointToCursor(26, 20, layout)).toEqual({ path: second.textNodePath, offset: 1 });
    expect(docPointToCursor(95, 20, layout)).toEqual({ path: second.textNodePath, offset: 1 });
    expect(docPointToCursor(190, 60, layout)).toEqual({ path: empty.textNodePath, offset: 0 });
  });

  it('uses block placement and the deepest container while preserving noneditable filtering', () => {
    const outer = fragment([0, 0, 0, 0, 0], 8, 'A');
    const nested = fragment([0, 0, 0, 1, 0, 0], 58, 'B');
    const atom = { ...outer, editable: false };
    const layout = snapshot([outer, nested, atom], 100);
    layout.lines = layout.lines.map((line) => ({ ...line, y: line.y + 100 }));
    const nestedBox = { x: 50, y: 0, width: 50, height: 80, contentPath: [0, 0, 0, 1] };
    layout.blocks = [{ ...layout.blocks![0], boxes: [...layout.blocks![0].boxes!, nestedBox] }];
    expect(docPointToCursor(95, 120, layout)).toEqual({ path: nested.textNodePath, offset: 1 });
  });

  it('limits bidirectional caret candidates to the containing cell', () => {
    const rtl = fragment([0, 0, 0, 0, 0], 8, 'אב');
    rtl.chars = rtl.chars.map((char, index) => ({ ...char, bidiLevel: 1, visualX: 10 - index * 10 }));
    rtl.cursorXOffsets = [20, 10, 0];
    const right = fragment([0, 0, 1, 0, 0], 108, 'C');
    expect(docPointToCursor(99, 20, snapshot([rtl, right]))).toEqual({ path: rtl.textNodePath, offset: 0 });
  });
});

it('BUG-1453 resolves a click near the top of a large glyph inside its own line box', () => {
  const first = fragment([0,0],0,'ABC');
  const next = { ...fragment([1,0],0,'Z'), y: 100, height: 86, fontAscent: 69 };
  expect(docPointToCursor(2,35,{ lines:[first,next] }).path).toEqual([1,0]);
  expect(docPointToCursor(2,20,{ lines:[first,next] }).path).toEqual([0,0]);
});
