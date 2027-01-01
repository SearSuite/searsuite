import { DocTransaction } from '@searsuite/sear-domain-commands';
import {
  DocTableNodeType, DocTableSelectionMode, isCollapsed, isDocTextSelection, isDocTableSelection,
  resolveDocTableGrid, type DocClipboardFragment, type DocSelectionContext, type DocSelectionState,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { RichDocOT } from '@searsuite/sear-domain-ot';
import { resizeDocTableGrid } from './DocTableGridResize';
import { readSource } from './planDocTableSelectionPaste';

/** Preflight a cell paste on a detached grid so an invalid transfer never publishes a partial resize. */
export function prepareDocTablePaste(
  selection: DocSelectionState, fragment: DocClipboardFragment, context: DocSelectionContext,
) {
  const cells = selection.selections.filter(isDocTableSelection);
  if (cells.length !== 1) return;
  const [cell] = cells;
  const caret = selection.selections.find(isDocTextSelection);
  const tables = fragment.blocks.filter((block) => block.type === DocTableNodeType.Table);
  const text = fragment.blocks.filter((block) => block.type !== DocTableNodeType.Table);
  const mixed = selection.selections.length === 2 && caret && isCollapsed(caret) && caret.head.path.length === 2 &&
    tables.length === 1 && text.length && text.every((block) => context.nodes.textBlock(block.type))
    ? { caret, blocks: text } : undefined;
  if (!mixed && selection.selections.length !== 1) return;
  const transfer = mixed ? { blocks: tables } : fragment;
  const result = { selection: { ...selection, selections: cells }, transfer, mixed, context };
  if (cell.tablePath.length !== 1 || cell.mode !== DocTableSelectionMode.Cells ||
      cell.anchor.row !== cell.head.row || cell.anchor.column !== cell.head.column) return result;
  const index = cell.tablePath[0], table = context.document[index];
  if (table?.type !== DocTableNodeType.Table) return result;
  const source = readSource(transfer, context);
  if (!source?.length) return result;
  const grid = resolveDocTableGrid(table);
  const rows = Math.max(grid.rows.length, cell.anchor.row + source.length);
  const columns = Math.max(grid.columns, cell.anchor.column + source.reduce((max, row) => Math.max(max, row.length), 0));
  if (rows === grid.rows.length && columns === grid.columns) return result;
  const resize = new DocTransaction();
  if (!resizeDocTableGrid(resize, table, index, { rows, columns }, false, context.nodes)) return result;
  const operations = resize.steps.flatMap((step) => step.ops);
  const root = RichDocOT.applyCopyOnWrite({ type: 'doc', content: context.document }, operations, (node) => node);
  return { ...result, resize, context: { ...context, document: root.content as RichDocNode[] } };
}
