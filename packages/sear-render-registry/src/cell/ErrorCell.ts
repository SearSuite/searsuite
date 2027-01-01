import { CellType } from '@searsuite/sear-domain-cell-types';
import { type HexColor } from '@searsuite/sear-foundation-utils';
import { FixBoxNode, TextNode } from '@searsuite/sear-render-node';
import { Cell, type CellProperties } from '../Cell';

/** Paints a constant error code using the same color as a calculated error. */
export class ErrorCell extends Cell<CellProperties<string>> {
  public static readonly symbol = Symbol.for(CellType.Error);

  getDisplayText(): string {
    return this.data.value ?? '';
  }

  render() {
    return new FixBoxNode(this.positionRect, this.properties).add(
      new TextNode(this.getDisplayText(), this.positionRect, { ...this.properties, textColor: '#FF0000' as HexColor }),
    );
  }
}
