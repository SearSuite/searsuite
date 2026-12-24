import { assertSheetVerticalAlignment } from '@searsuite/sear-domain-cell-types';
import { assertSheetCellFill } from '@searsuite/sear-plugin-cell-fill';
import { cloneCellBorder } from '@searsuite/sear-plugin-cell-border';
import { SheetFormatTransferRegistry } from '@searsuite/sear-assembly-plugin';
import {
  DocTableCellFormatAttribute,
  DocTableNodeType,
  isDocTableSelection,
  type DocClipboardFragment,
  type Schema,
  type TableAttrs,
  type DocSelectionAttributeUpdate,
} from '@searsuite/sear-domain-doc';
import { MatrixOTActionName, isUpdateCellOperation, type UpdateCellOTOperation } from '@searsuite/sear-domain-ot';
import { decodeSheetClipboardFormats, SHEET_CLIPBOARD_MIME_TYPE, sheetClipboardFormatRanges,
  type SheetClipboardDecodedRange } from '@searsuite/sear-plugin-clipboard';
import { type DocClipboardCodecRegistry } from '../../clipboard/DocClipboardCodecRegistry';
import { type DocTableClipboardCodec } from './DocTableClipboardCodec';
import { createDocTableFormatOwners, docTableFormatOwners } from './DocTableFormatOwners';
import { planDocTableFormatUpdates } from './DocTableCellFormats';

/** The ordinary Doc validator checks the decoded rich content before rectangular paste planning. */
export class DocTableRangeFragment implements DocClipboardFragment {
  public readonly blocks: readonly Schema[];

  public constructor(public readonly range: SheetClipboardDecodedRange) {
    this.blocks = [{
      type: DocTableNodeType.Table,
      content: range.rows.map((row) => ({
        type: DocTableNodeType.Row,
        content: row.map((cell) => ({
          type: DocTableNodeType.Cell,
          content: cell ? cell.value as Schema[] : [],
        })),
      })),
    }];
  }
}

/** Native Doc fragments take precedence over the optional Sheet range, followed by HTML and text. */
export function registerDocTableRangeCodec(registry: DocClipboardCodecRegistry, codec: DocTableClipboardCodec): void {
  registry.register({
    mimeType: SHEET_CLIPBOARD_MIME_TYPE,
    priority: 90,
    acceptsSelection: (selection) => selection.selections.length === 1 && selection.selections.every(isDocTableSelection),
    encode: () => null,
    decode(value, { selection }) {
      const item = selection?.selections[0];
      if (!item || !isDocTableSelection(item)) return null;
      const payload = decodeSheetClipboardFormats({ [SHEET_CLIPBOARD_MIME_TYPE]: value });
      if (!payload?.structured) return null;
      const target: [number, number] = [Math.min(item.anchor.row, item.head.row), Math.min(item.anchor.column, item.head.column)];
      const decoded = codec.decode(payload, { target });
      const width = decoded.rows[0]?.length;
      if (!width || decoded.rows.some((row) => row.length !== width)) return null;
      return new DocTableRangeFragment(decoded);
    },
  });
}

/** A missing owner leaves destination styling intact, while an explicitly empty capture clears it. */
export function hasDocTableFillTransfer(source: SheetClipboardDecodedRange, offset: number) {
  const captured = source.ownerFormatsByRow?.[offset] ?? source.ownerFormats;
  return captured?.some(({ id }) => id === docTableFormatOwners[DocTableCellFormatAttribute.Fill].formatTransferId);
}

// Portable MIME values cross a host boundary. Apply the same validation used by Sheet matrices.
const validateFormat = {
  [DocTableCellFormatAttribute.Fill]: assertSheetCellFill,
  [DocTableCellFormatAttribute.VerticalAlignment]: assertSheetVerticalAlignment,
  [DocTableCellFormatAttribute.Border]: cloneCellBorder,
};

/** Uses detached Sheet format owners to plan against the actual destination, including neighboring border edges. */
export function planDocTableRangeFormats(source: SheetClipboardDecodedRange, path: readonly number[], attrs: TableAttrs,
  shape: [number, number], start: [number, number], end: [number, number]): DocSelectionAttributeUpdate[] {
  if (!source.ownerFormats?.length && !source.ownerFormatsByRow?.length) return [];
  const registry = new SheetFormatTransferRegistry();
  for (const owner of createDocTableFormatOwners(attrs, shape)) owner.create().registerFormatTransfers(registry);
  const plans = sheetClipboardFormatRanges(source, start, end)
    .flatMap(({ captured, range }) => registry.planPortable(captured, range));
  const updates: DocSelectionAttributeUpdate[] = [];
  for (const attribute of Object.values(DocTableCellFormatAttribute)) {
    const owner = docTableFormatOwners[attribute];
    const operations: UpdateCellOTOperation<unknown>[] = [];
    for (const plan of plans) {
      if (plan.target !== owner.pluginKey) continue;
      for (const operation of plan.operations) {
        if (!isUpdateCellOperation(operation)) continue;
        const { value } = operation[MatrixOTActionName.UpdateCell];
        if (value !== null) validateFormat[attribute](value);
        operations.push(operation);
      }
    }
    const previous = attrs?.[attribute];
    const change = planDocTableFormatUpdates(previous, shape, operations);
    if (change) updates.push({ path, attribute, value: change.data });
  }
  return updates;
}
