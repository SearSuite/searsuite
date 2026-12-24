import {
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
  for (const [offset, { cells }] of rows.entries()) {
    const transferFill = range && hasDocTableFillTransfer(range, offset);
    for (const cell of cells) {
      if (cell.start < from[1] || cell.start > endColumn) continue;
      const row = source[(cell.row - from[0]) % source.length];
      const content = row[(cell.start - from[1]) % width];
      if (!content) continue;
      updates.push({ path: [...selection.tablePath, cell.row, cell.childIndex], content });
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
