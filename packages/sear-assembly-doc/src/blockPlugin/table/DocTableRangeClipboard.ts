import { assertSheetVerticalAlignment } from '@searsuite/sear-domain-cell-types';
import { assertSheetCellFill } from '@searsuite/sear-plugin-cell-fill';
import { cloneCellBorder } from '@searsuite/sear-plugin-cell-border';
import { SheetFormatTransferRegistry } from '@searsuite/sear-assembly-plugin';
import {
  DocTableCellFormatAttribute,
  DocTableNodeType,
  isDocTableSelection,
  type DocClipboardFragment,
  type DocTableGrid,
  type DocSelectionState,
  type Schema,
  type TableAttrs,
  type DocSelectionAttributeUpdate,
} from '@searsuite/sear-domain-doc';
import { CSRMatrix } from '@searsuite/sear-domain-matrix';
import { MatrixOTActionName, isUpdateCellOperation, type UpdateCellOTOperation } from '@searsuite/sear-domain-ot';
import { convertDocTableToSheet } from '../tableSheetAdapter/convertDocTableToSheet';
import { decodeSheetClipboardFormats, encodeSheetClipboardFormats, SHEET_CLIPBOARD_MIME_TYPE, sheetClipboardFormatRanges,
  type SheetClipboardDecodedRange, type SheetClipboardMergedRange } from '@searsuite/sear-plugin-clipboard';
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

/** Reuses the owner's transfer protocol in both directions without changing the live table. */
function createFormatRegistry(attrs: TableAttrs, shape: [number, number]) {
  const registry = new SheetFormatTransferRegistry();
  for (const owner of createDocTableFormatOwners(attrs, shape)) owner.create().registerFormatTransfers(registry);
  return registry;
}

/** Place disjoint sparse owners and spans at the same offsets as their packed cell content. */
export function packDocTableRanges(parts: readonly { block: Schema; grid: DocTableGrid }[],
  horizontal: boolean, shape: [number, number]): SheetClipboardDecodedRange {
  const attrs: TableAttrs = {};
  const merges: SheetClipboardMergedRange[] = [];
  const matrices = new Map<DocTableCellFormatAttribute, CSRMatrix<unknown>>();
  let top = 0, left = 0;
  for (const { block, grid } of parts) {
    for (const attribute of Object.values(DocTableCellFormatAttribute)) {
      const data = (block.attrs as TableAttrs | undefined)?.[attribute];
      if (!data) continue;
      const target = matrices.get(attribute) ?? new CSRMatrix<unknown>(undefined, shape);
      const source = new CSRMatrix(data, [grid.rows.length, grid.columns]);
      source.forEachStored((value, r, c) => target.addItem(top + r, left + c, value));
      matrices.set(attribute, target);
    }
    if (grid.hasSpans) for (const { cells } of grid.rows) for (const cell of cells) {
      if (cell.end === cell.start + 1 && cell.endRow === cell.row + 1) continue;
      merges.push({ start: [top + cell.row, left + cell.start], end: [top + cell.endRow - 1, left + cell.end - 1] });
    }
    if (horizontal) left += grid.columns;
    else top += grid.rows.length;
  }
  for (const [attribute, matrix] of matrices) attrs[attribute] = matrix.toCSRData();
  const ownerFormats = createFormatRegistry(attrs, shape).capturePortable({ start: [0, 0], end: [shape[0] - 1, shape[1] - 1] });
  // Content remains in the rich Doc source. The Sheet projection needs only the logical footprint.
  return { rows: Array.from({ length: shape[0] }, () => Array<null>(shape[1]).fill(null)), ownerFormats, merges };
}

/** The selected table fragment is already projected to a local origin by the selection owner. */
function encodeTableRange(fragment: DocClipboardFragment, codec: DocTableClipboardCodec) {
  const [table] = fragment.blocks;
  if (fragment.blocks.length !== 1 || table?.type !== DocTableNodeType.Table) return null;
  const { sheetMatrix, cellMergeMatrix } = convertDocTableToSheet(table);
  const [height, width] = sheetMatrix.shape;
  if (!height || !width) return null;
  const registry = createFormatRegistry(table.attrs as TableAttrs, [height, width]);
  const payload = codec.encode({ start: [0, 0], end: [height - 1, width - 1] }, {
    readCell: (row, column) => sheetMatrix.getItem(row, column),
    readCellFormat: () => null,
    captureOwnerFormats: (range) => registry.capturePortable(range),
    captureMergedRanges: () => cellMergeMatrix.getRanges().map((rect) => ({
      start: rect.getPoint(0), end: rect.getPoint(1),
    })),
  });
  return encodeSheetClipboardFormats(payload)[SHEET_CLIPBOARD_MIME_TYPE] ?? null;
}

const acceptsTableRange = (selection: DocSelectionState) =>
  selection.selections.length === 1 && selection.selections.every(isDocTableSelection);

/** A cell selection consumes the portable grid before the general block fragment. */
export function registerDocTableRangeCodec(registry: DocClipboardCodecRegistry, codec: DocTableClipboardCodec): void {
  registry.register({
    mimeType: SHEET_CLIPBOARD_MIME_TYPE,
    priority: 110,
    acceptsSelection: acceptsTableRange,
    encode: (fragment, { selection }) => selection && acceptsTableRange(selection)
      ? encodeTableRange(fragment, codec) : null,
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
  const registry = createFormatRegistry(attrs, shape);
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
