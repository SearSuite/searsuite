import { type PositionRect } from '@searsuite/sear-foundation-rect';
import { type HexColor } from '@searsuite/sear-foundation-utils';
import { FlatRectTree } from './FlatRectTree';

/** Simple BVH spatial index using the common flat rectangle implementation. */
export class BVH<T extends { rect: PositionRect<HexColor> }> extends FlatRectTree<T> {
  public constructor() { super(4); }
}
