import { type PositionRect } from '@searsuite/sear-foundation-rect';
import { type HexColor } from '@searsuite/sear-foundation-utils';
import { FlatRectTree } from './FlatRectTree';

/** Simple RTree spatial index using the common flat rectangle implementation. */
export class RTree<T extends { rect: PositionRect<HexColor> }> extends FlatRectTree<T> {
  public constructor() { super(4); }
}
