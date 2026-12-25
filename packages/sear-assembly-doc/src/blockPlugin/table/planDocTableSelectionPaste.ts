import {
  findDocTableGridCell,
  type DocTableGrid,
  DocTableNodeType,
  DocTableSelectionMode,
  resolveDocTableGrid,
  resolveNode,
  type DocClipboardFragment,
  type DocSelectionContext,
  type DocSelectionPasteUpdate,
  type TableAttrs,
  type DocTableSelection,
  type RichDocNode,
  type Schema,
} from '@searsuite/sear-domain-doc';
import { assertClipboardMergedRanges, assertPasteMergeTarget, type SheetClipboardDecodedRange,
  type SheetClipboardMergedRange } from '@searsuite/sear-plugin-clipboard';
import { docTableSpanAttributes } from './DocTableStructure';
import { clearDocTableLocalFill } from './DocTableCellFormats';
import { DocTableRangeFragment, hasDocTableFillTransfer, planDocTableRangeFormats } from './DocTableRangeClipboard';
import { resolveDocTableSelectionRange } from './DocTableSelection';

/** Projects a portable table or text fragment onto existing Doc cell anchors. */
export function planDocTableSelectionPaste(
  selection: DocTableSelection,
  fragment: DocClipboardFragment,
  context: DocSelectionContext,
): readonly DocSelectionPasteUpdate[] | undefined {
  const table = resolveNode(context.document, [...selection.tablePath]);
  if (!table) return undefined;
  const grid = resolveDocTableGrid(table);
  const target = resolveDocTableSelectionRange(selection, table, grid);
  if (!target) return undefined;
  const source = readSource(fragment, context);
  if (!source?.length) return undefined;
  const [from, to] = target.shape;
  const endRow =
    selection.mode === DocTableSelectionMode.Cells && from[0] === to[0]
      ? Math.min(grid.rows.length - 1, from[0] + source.length - 1)
      : to[0];
  const width = source.reduce((max, row) => Math.max(max, row.length), 0);
  if (!width) return undefined;
  const endColumn =
    selection.mode === DocTableSelectionMode.Cells && from[1] === to[1]
      ? Math.min(grid.columns - 1, from[1] + width - 1)
      : to[1];
  const rows = grid.rows.slice(from[0], endRow + 1);
  // Imported ragged rows contain no source cells at their gaps. Reject the entire paste.
  if (rows.some((row) => row.end <= endColumn || row.gaps.some((gap) => gap.start <= endColumn && gap.end > from[1])))
    return undefined;
  const updates: DocSelectionPasteUpdate[] = [];
  const range = fragment instanceof DocTableRangeFragment ? fragment.range : undefined;
  const projection = range && projectMerges(range, grid, from, [endRow, endColumn]);
  if (range && !projection) return undefined;
  for (const [offset, { cells }] of rows.entries()) {
    const transferFill = range && hasDocTableFillTransfer(range, offset);
    for (const cell of cells) {
      if (cell.start < from[1] || cell.start > endColumn) continue;
      const path = [...selection.tablePath, cell.row, cell.childIndex];
      const merge = projection?.get(offset * (endColumn - from[1] + 1) + cell.start - from[1]);
      if (merge && (merge.start[0] !== cell.row || merge.start[1] !== cell.start)) {
        updates.push({ path, remove: true });
        continue;
      }
      if (merge && cell.end === cell.start + 1 && cell.endRow === cell.row + 1) {
        for (const [attribute, value] of docTableSpanAttributes({
          ...cell, end: merge.end[1] + 1, endRow: merge.end[0] + 1,
        })) updates.push({ path, attribute, value });
      }
      const row = source[(cell.row - from[0]) % source.length];
      const content = row[(cell.start - from[1]) % width];
      if (!content) continue;
      updates.push({ path, content });
      if (transferFill) {
        const reset = clearDocTableLocalFill(table, selection.tablePath, cell);
        if (reset) updates.push(reset);
      }
    }
  }
  if (range) {
    try {
      updates.push(...planDocTableRangeFormats(range, selection.tablePath, table.attrs as TableAttrs,
        [grid.rows.length, grid.columns], [...from], [endRow, endColumn]));
    } catch {
      // Malformed portable owner data invalidates the entire plan before the first transaction step.
      return undefined;
    }
  }
  return updates;
}

/** Resolve every covered coordinate before changing any physical child indexes. */
function projectMerges(range: SheetClipboardDecodedRange, grid: DocTableGrid, start: readonly number[], end: [number, number]) {
  const height = end[0] - start[0] + 1, width = end[1] - start[1] + 1;
  const rows = range.rows.length, columns = range.rows[0].length;
  const result = new Map<number, SheetClipboardMergedRange>();
  if (range.merges !== undefined && !Array.isArray(range.merges)) return undefined;
  if (!range.merges?.length && !grid.hasSpans) return result;
  if (range.merges?.length && (height % rows || width % columns)) return undefined;
  try {
    assertClipboardMergedRanges(range.merges ?? [], range.rows);
    for (let row = start[0]; row <= end[0]; row += rows) {
      for (let column = start[1]; column <= end[1]; column += columns) {
        assertPasteMergeTarget([row, column], range.rows, {
          getMergedRange(r, c) {
            const cell = findDocTableGridCell(grid, r, c);
            if (!cell || (cell.end === cell.start + 1 && cell.endRow === cell.row + 1)) return null;
            return { start: [cell.row, cell.start], end: [cell.endRow - 1, cell.end - 1] };
          },
        }, range.merges);
        for (const merge of range.merges ?? []) {
          const placed: SheetClipboardMergedRange = {
            start: [row + merge.start[0], column + merge.start[1]],
            end: [row + merge.end[0], column + merge.end[1]],
          };
          for (let r = merge.start[0]; r <= merge.end[0]; r++) {
            for (let c = merge.start[1]; c <= merge.end[1]; c++) {
              if ((r !== merge.start[0] || c !== merge.start[1]) && range.rows[r][c]) return undefined;
              result.set((row + r - start[0]) * width + column + c - start[1], placed);
            }
          }
        }
      }
    }
    return result;
  } catch {
    return undefined;
  }
}

function readSource(fragment: DocClipboardFragment, context: DocSelectionContext): (readonly Schema[])[][] | undefined {
  if (fragment.blocks.length === 1 && fragment.blocks[0].type === DocTableNodeType.Table) {
    const table = context.nodes.create(fragment.blocks[0]);
    const grid = resolveDocTableGrid(table);
    return grid.rows.map(({ cells }) => {
      const row = Array<readonly Schema[]>(grid.columns).fill([]);
      for (const cell of cells) row[cell.start] = table.content[cell.row].content[cell.childIndex].content;
      return row;
    });
  }
  if (!fragment.blocks.every((block) => block.content?.every((child) => context.nodes.isTextType(child.type))))
    return undefined;
  return fragment.blocks.map((block) => {
    const plain = (block.content ?? []).map((child) => ('text' in child ? child.text ?? '' : '')).join('');
    if (!plain.includes('\t')) return [[block]];
    return plain.split('\t').map((text) => [
      {
        type: context.nodes.requireDefaultBlockType(),
        content: [
          {
            type: context.nodes.requireDefaultTextType(),
            text,
          },
        ],
      },
    ]);
  });
}
