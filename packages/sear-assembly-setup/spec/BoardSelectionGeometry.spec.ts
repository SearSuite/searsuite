import {
  BoardResizeCorner,
  boardMarqueeBounds,
  boardSelectionBounds,
  hitBoardResizeCorner,
  moveBoardSelection,
  resizeBoardSelection,
} from '../src/board/runtimePlugin/selection/BoardSelectionGeometry';
import { BoardNodeType, type BoardNode } from '@searsuite/sear-domain-board';

const nodes: BoardNode[] = [
  { id: 'a', type: BoardNodeType.Doc, resourceId: 'd', x: -40, y: 20, width: 80, height: 40, zIndex: 0 },
  { id: 'b', type: BoardNodeType.Sheet, resourceId: 's', x: 60, y: 60, width: 40, height: 80, zIndex: 1 },
];
const bounds = boardSelectionBounds(nodes)!;

describe('Board selection geometry', () => {
  it('uses signed world geometry and consistent corner hit regions', () => {
    expect(bounds).toMatchObject({ x: -40, y: 20, width: 140, height: 120 });
    expect(boardSelectionBounds([])).toBeUndefined();
    expect(boardMarqueeBounds({ x: 20, y: 10 }, { x: -20, y: 30 })).toMatchObject({
      x: -20,
      y: 10,
      width: 40,
      height: 20,
    });
    expect(hitBoardResizeCorner(bounds, { x: -43, y: 23 }, 5)).toBe(BoardResizeCorner.TopLeft);
    expect(hitBoardResizeCorner(bounds, { x: 100, y: 140 }, 5)).toBe(BoardResizeCorner.BottomRight);
    expect(hitBoardResizeCorner(bounds, { x: 0, y: 20 }, 5)).toBeUndefined();
    expect(moveBoardSelection(nodes, { x: -20, y: 10 }).get('a')).toEqual({ x: -60, y: 30, width: 80, height: 40 });
  });

  it('scales every selected member around the fixed opposing corner', () => {
    const resized = resizeBoardSelection(nodes, bounds, BoardResizeCorner.TopLeft, { x: -140, y: -120 }, false);
    expect(resized.get('a')).toEqual({ x: -180, y: -100, width: 160, height: 80 });
    expect(resized.get('b')).toEqual({ x: 20, y: -20, width: 80, height: 160 });
    const proportional = resizeBoardSelection(nodes, bounds, BoardResizeCorner.BottomRight, { x: 140, y: 120 }, true);
    expect(proportional.get('a')).toEqual({ x: -40, y: 20, width: 160, height: 80 });
    expect(proportional.get('b')).toEqual({ x: 160, y: 100, width: 80, height: 160 });
    const clamped = resizeBoardSelection(nodes, bounds, BoardResizeCorner.BottomRight, { x: -999, y: -999 }, false);
    expect(clamped.get('a')).toMatchObject({ width: 48, height: 24 });
    expect(clamped.get('b')).toMatchObject({ width: 24, height: 48 });
  });
});

it('BUG-1486 chooses the closest handle in overlapping corner hit areas', () => {
  const narrow = { x: 48, y: 60, width: 24, height: 200 };
  expect(hitBoardResizeCorner(narrow, { x:71, y:260 }, 25)).toBe(BoardResizeCorner.BottomRight);
  expect(hitBoardResizeCorner(narrow, { x:49, y:260 }, 25)).toBe(BoardResizeCorner.BottomLeft);
});
