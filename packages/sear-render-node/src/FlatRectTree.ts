import { PositionRect } from '@searsuite/sear-foundation-rect';
import { type HexColor } from '@searsuite/sear-foundation-utils';
import { Tree } from './Tree';

/** Flat rectangle index shared by the simple spatial-index implementations. */
export abstract class FlatRectTree<T extends { rect: PositionRect<HexColor> }> extends Tree<T> {
  #entries: { rect: PositionRect<HexColor>; data: T }[] = [];
  protected constructor(capacity: number) {
    super(new PositionRect<HexColor>(0, 0, 100000, 100000), capacity);
  }
  public insert(data: T): boolean {
    this.#entries.push({ rect: data.rect, data });
    return true;
  }
  public remove(data: T): boolean {
    this.#entries = this.#entries.filter((entry) => entry.data !== data);
    return true;
  }
  public query(range: PositionRect<HexColor>): T[] {
    return this.#entries
      .filter(
        ({ rect }) =>
          rect.x + rect.width >= range.x &&
          rect.x <= range.x + range.width &&
          rect.y + rect.height >= range.y &&
          rect.y <= range.y + range.height,
      )
      .map(({ data }) => data);
  }
  public clear(): void {
    this.#entries = [];
  }
  public getBoundary(): PositionRect<HexColor> {
    return this.boundary;
  }
  public updateBoundary(boundary: PositionRect<HexColor>): void {
    this.boundary = boundary;
    this.clear();
  }
  public toJSON(): object {
    return { boundary: this.boundary.toJSON(), size: this.#entries.length };
  }
}
