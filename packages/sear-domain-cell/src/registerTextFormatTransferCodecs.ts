import { deepEqual } from '@searsuite/sear-foundation-utils';
import { ParagraphNode, TextNode, stringToRichDoc } from '@searsuite/sear-domain-doc';
import { CellType, type CellFormatTransferRegistry, type CellFormatTransferCodec } from '@searsuite/sear-domain-cell-types';
import { type Schema } from '@searsuite/sear-domain-doc-schema';

/** Pure document formatting supplied by an embedded editor implementation. */
export interface CellDocumentFormatting {
  capture(document: readonly Schema[]): Readonly<Record<string, unknown>>;
  apply(document: readonly Schema[], format: Readonly<Record<string, unknown>>): Schema[];
}
/** Text cell type composition; numeric and formula values remain with their own codecs. */
export function registerTextFormatTransferCodecs(
  registry: CellFormatTransferRegistry,
  readFormatting: () => CellDocumentFormatting | undefined,
): () => void {
  const richText: CellFormatTransferCodec = {
    cellType: CellType.RichText,
    capture: (cell) => Array.isArray(cell.value) ? readFormatting()?.capture(cell.value as Schema[]) ?? {} : {},
    apply: (cell, format) => {
      const formatting = readFormatting();
      return formatting && Array.isArray(cell.value)
        ? { ...cell, value: formatting.apply(cell.value as Schema[], format) } : cell;
    },
    applyTextStyle: (cell, attrs) => {
      const formatting = readFormatting();
      if (!formatting || !Array.isArray(cell.value)) return undefined;
      const document = cell.value as Schema[];
      const next = formatting.apply(document, { ...formatting.capture(document), ...attrs });
      return { cell: { ...cell, value: next }, style: formatting.capture(next) };
    },
  };
  const plainText: CellFormatTransferCodec = {
    cellType: CellType.String,
    capture: () => ({}),
    apply: (cell, format) => {
      const formatting = readFormatting();
      if (!formatting || !Object.keys(format).length) return cell;
      const document: Schema[] = [
        { type: ParagraphNode.nodeType, content: [{ type: TextNode.nodeType, text: String(cell.value ?? '') }] },
      ];
      return { ...cell, type: CellType.RichText, value: formatting.apply(document, format) };
    },
    applyTextStyle: (cell, attrs) => {
      const formatting = readFormatting();
      if (!formatting || typeof cell.value !== 'string') return undefined;
      const document = stringToRichDoc(cell.value);
      const current = formatting.capture(document);
      const next = formatting.apply(document, { ...current, ...attrs });
      const style = formatting.capture(next);
      // A plain string stays a string when the supported attributes are unchanged.
      const unchanged = deepEqual(current, style);
      return { cell: unchanged ? cell : { ...cell, type: CellType.RichText, value: next }, style };
    },
  };
  const disposers = [richText, plainText].map((codec) => registry.register(codec));
  return () => disposers.reverse().forEach((dispose) => dispose());
}
