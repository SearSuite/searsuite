import { PositionRect } from '@searsuite/sear-foundation-rect';
import type { HexColor } from '@searsuite/sear-foundation-utils';
import { FrameDirtyTracker } from '../src/FrameDirtyTracker';
import { QuadTree } from '../src/QuadTree';

describe('FrameDirtyTracker', () => {
  it('retains every scene mutation until the frame is consumed, including overlapping regions', () => {
    const tree = new QuadTree(new PositionRect<HexColor>(0, 0, 0, 0), 16);
    const tracker = new FrameDirtyTracker(tree);
    const removedNodeRect = new PositionRect<HexColor>(80, 40, 120, 60);
    const replacementNodeRect = new PositionRect<HexColor>(160, 70, 120, 60);

    tracker.mark(removedNodeRect);
    tracker.mark(replacementNodeRect);
    tracker.mark(new PositionRect<HexColor>(80, 40, 120, 60));
    tracker.mark(new PositionRect<HexColor>(160, 70, 120, 60));

    const dirtyRects = tracker.query(tracker.getBoundary());
    expect(dirtyRects).toHaveLength(2);
    expect(dirtyRects).toEqual(expect.arrayContaining([removedNodeRect, replacementNodeRect]));

    tracker.clear();
    expect(tracker.query(tracker.getBoundary())).toEqual([]);
  });
});
