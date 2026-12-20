import { type RenderContext } from '@searsuite/sear-render-context';
import { type RichTextBlockBox } from '@searsuite/sear-domain-doc';
import { RichTextBlockNode } from '../src/RichTextBlockNode';
import { type RichTextLineRenderer } from '../src/RichTextLinePainter';

type Rect = readonly [number, number, number, number];

function paint(boxes: readonly RichTextBlockBox[], viewScale = 1) {
  const paths: Rect[][] = [];
  let path: Rect[] = [];
  const context = {
    getViewScale: () => viewScale,
    save: jest.fn(),
    restore: jest.fn(),
    setStrokeStyle: jest.fn(),
    setLineWidth: jest.fn(),
    setFillStyle: jest.fn(),
    beginPath: () => {
      path = [];
    },
    rect: (x: number, y: number, width: number, height: number) => {
      path.push([x, y, width, height]);
    },
    fill: () => {
      paths.push(path);
    },
    moveTo: jest.fn(),
    lineTo: jest.fn(),
    stroke: jest.fn(),
    strokeRect: jest.fn(),
  };
  new RichTextBlockNode({
    block: { id: 'table', index: 0 },
    lines: [],
    font: '16px sans-serif',
    rect: { x: 10.25, y: 20.75, width: 100, height: 60 },
    lineRenderer: {} as RichTextLineRenderer,
    boxes,
  }).drawScene(context as unknown as RenderContext);
  const coverage = (x: number, y: number) =>
    paths.filter((rects) =>
      rects.some(([left, top, width, height]) => x >= left && x < left + width && y >= top && y < top + height),
    ).length;
  return { context, paths, coverage };
}

it('preserves the complete rectangle stroke when edge ownership is omitted', () => {
  const { context } = paint([{ x: 0, y: 0, width: 50, height: 30, borderColor: '#aaa' }]);
  expect(context.strokeRect).toHaveBeenCalledWith(10.75, 21.25, 49, 29);
});

it('clips overflowing text to its content box without clipping lines that already fit', () => {
  const context = {
    save: jest.fn(), restore: jest.fn(), beginPath: jest.fn(), rect: jest.fn(), clip: jest.fn(),
  };
  const paintLine = jest.fn();
  const line = { charStartOffset: 0, y: 15, height: 20, fontAscent: 14 };
  const overflowing = { ...line, textNodePath: [0, 0, 0, 0], x: 2, chars: [{ char: '宽', width: 16 }] };
  const fitting = { ...line, textNodePath: [0, 0, 1, 0], x: 15, chars: [{ char: 'A', width: 8 }] };
  new RichTextBlockNode({
    block: { id: 'table', index: 0 },
    lines: [overflowing, fitting],
    font: '16px sans-serif',
    rect: { x: 10, y: 20, width: 40, height: 30 },
    lineRenderer: { paint: paintLine } as unknown as RichTextLineRenderer,
    boxes: [
      { contentPath: [0, 0, 0], x: 0, y: 0, width: 10, height: 30 },
      { contentPath: [0, 0, 1], x: 10, y: 0, width: 30, height: 30 },
    ],
  }).drawScene(context as unknown as RenderContext);
  expect(context.rect).toHaveBeenCalledTimes(1);
  expect(context.rect).toHaveBeenCalledWith(10, 20, 10, 30);
  expect(context.clip).toHaveBeenCalledTimes(1);
  expect(paintLine).toHaveBeenCalledTimes(2);
});

it.each([0.75, 1, 2])('joins owned table edges without gaps or doubled lines at width %s', (borderWidth) => {
  const boxes = [
    { x: 0, y: 0, borderEdges: {} },
    { x: 50, y: 0, borderEdges: { left: false } },
    { x: 0, y: 30, borderEdges: { top: false } },
    { x: 50, y: 30, borderEdges: { top: false, left: false } },
  ].map((box) => ({ ...box, width: 50, height: 30, borderWidth, borderColor: '#aaa' }));
  const { coverage, context } = paint(boxes);
  expect(context.strokeRect).not.toHaveBeenCalled();
  // Top and bottom boundaries and the middle horizontal line must span column joins.
  for (const y of [20.75 + borderWidth / 2, 50.75 - borderWidth / 2, 80.75 - borderWidth / 2]) {
    for (let x = 10.25 + borderWidth / 4; x < 110.25; x += borderWidth / 4) {
      expect(coverage(x, y)).toBeGreaterThan(0);
    }
  }
  // Every vertical edge must span the row joins, including the four outside corners.
  for (const x of [10.25 + borderWidth / 2, 60.25 - borderWidth / 2, 110.25 - borderWidth / 2]) {
    for (let y = 20.75 + borderWidth / 4; y < 80.75; y += borderWidth / 4) {
      expect(coverage(x, y)).toBeGreaterThan(0);
    }
  }
  // Away from intersections, one owner paints the shared edge at exactly the requested width.
  expect(coverage(60.25 - borderWidth / 2, 35.75)).toBe(1);
  expect(coverage(35.25, 50.75 - borderWidth / 2)).toBe(1);
  expect(coverage(60.25 + borderWidth / 4, 35.75)).toBe(0);
  expect(coverage(60.25 - borderWidth * 1.25, 35.75)).toBe(0);
  expect(coverage(35.25, 50.75 + borderWidth / 4)).toBe(0);
  expect(coverage(35.25, 50.75 - borderWidth * 1.25)).toBe(0);
});

it.each([0.5, 1, 1.6, 2])('keeps a view-sized owned border one screen unit wide at zoom %s', (scale) => {
  const { paths } = paint([
    {
      x: 0,
      y: 0,
      width: 50,
      height: 30,
      borderColor: '#aaa',
      borderWidth: 1,
      borderWidthInViewUnits: true,
      borderEdges: {},
    },
    { x: 50, y: 0, width: 50, height: 30, borderColor: '#aaa', borderWidth: 1, borderEdges: {} },
  ], scale);
  expect(paths[0][1][0] + paths[0][1][2]).toBeCloseTo(60.25);
  expect(paths[0][1][2] * scale).toBeCloseTo(1);
  expect(paths[0][2][3] * scale).toBeCloseTo(1);
  expect(paths[1][1][2]).toBe(1);
});
