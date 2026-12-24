import { CellClipboardCodecRegistry, CellType, type CellMatrixElement } from '@searsuite/sear-domain-cell-types';
import { stringToRichDoc } from '@searsuite/sear-domain-doc';
import { cloneCellMatrixElement } from '@searsuite/sear-domain-sheet';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { DefaultSheetClipboardCodec, type SheetClipboardDecodeContext, type SheetClipboardDecodedRange, type SheetClipboardPayload } from '@searsuite/sear-plugin-clipboard';

/** Doc tables store rich documents even when the source clipboard cell is a literal number or string. */
@Injectable()
export class DocTableClipboardCodec extends DefaultSheetClipboardCodec {
  /** Editor-local clipboard conversion for both table renderers. */
  public static readonly symbol = Symbol.for('DocTableClipboardCodec');

  public constructor(@Inject(CellClipboardCodecRegistry.symbol) private readonly cellCodecs: CellClipboardCodecRegistry) {
    super(cellCodecs);
  }

  public override decode(payload: SheetClipboardPayload, context: SheetClipboardDecodeContext): SheetClipboardDecodedRange {
    const decoded = super.decode(payload, context);
    return {
      ...decoded,
      rows: decoded.rows.map((row) => row.map((cell) =>
        cell && cell.type !== CellType.RichText ? this.decodePlainTextCell(this.cellCodecs.toPlainText(cell)) : cell,
      )),
    };
  }

  protected override decodePlainTextCell(text: string): CellMatrixElement | null {
    return text.length ? { type: CellType.RichText, value: cloneCellMatrixElement(stringToRichDoc(text)) } : null;
  }
}
