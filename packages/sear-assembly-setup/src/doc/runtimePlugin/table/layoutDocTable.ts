import {
  DocTableCellAttribute,
  parseRichTextParagraphSpacing,
  type LayoutLine,
  type RichTextBlockBox,
} from '@searsuite/sear-domain-doc';
import { type DocBlockContentLayout, type DocBlockLayoutInput } from '../../DocBlockLayoutRegistry';
import { layoutMergedDocTable } from './layoutMergedDocTable';

/** Table owns columns and vertical placement of its row layouts. */
export function layoutDocTable(input: DocBlockLayoutInput): DocBlockContentLayout {
  const rows = input.node.content;
  if (
    rows.some((row) =>
      row.content.some(
        ({ attrs }) =>
          (attrs[DocTableCellAttribute.RowSpan] ?? 1) !== 1 || (attrs[DocTableCellAttribute.ColumnSpan] ?? 1) !== 1,
      ),
    )
  ) {
    return layoutMergedDocTable(input);
  }
  const columns = rows.reduce((max, row) => Math.max(max, row.content.length), 1);
  const lines: LayoutLine[] = [];
  const boxes: RichTextBlockBox[] = [];
  let top = 0;
  rows.forEach((row, index) => {
    const layout = input.layoutChild(row, index, input.width, columns);
    for (const line of layout.lines) lines.push({ ...line, y: line.y + top });
    for (const box of layout.boxes ?? []) boxes.push({ ...box, y: box.y + top });
    top += layout.height;
  });
  return { lines, height: Math.max(32, top), boxes };
}

/** A row gives its cells equal widths and adopts the tallest cell's height. */
export function layoutDocTableRow(input: DocBlockLayoutInput): DocBlockContentLayout {
  const columns = input.columns ?? Math.max(1, input.node.content.length);
  const columnWidth = Math.max(1, input.width) / columns;
  const cells = input.node.content.map((cell, index) => input.layoutChild(cell, index, columnWidth));
  const height = cells.reduce((max, cell) => Math.max(max, cell.height), 32);
  const lines: LayoutLine[] = [];
  const boxes: RichTextBlockBox[] = [];
  for (let column = 0; column < columns; column++) {
    const cell = cells[column];
    for (const line of cell?.lines ?? []) lines.push({ ...line, x: line.x + column * columnWidth });
    for (const box of cell?.boxes ?? []) boxes.push({ ...box, x: box.x + column * columnWidth });
    boxes.push({
      contentPath: [...input.path, column],
      x: column * columnWidth,
      y: 0,
      width: columnWidth,
      height,
      borderColor: '#b8c1c9',
      borderWidth: 1,
      // The preceding cell/row owns each internal edge.
      borderEdges: { left: column === 0, top: input.path.at(-1) === 0 },
      ...(input.node.content[column]?.attrs['backgroundColor'] &&
      typeof input.node.content[column].attrs['backgroundColor'] === 'string'
        ? { backgroundColor: input.node.content[column].attrs['backgroundColor'] }
        : {}),
    });
  }
  return { lines, boxes, height };
}

/** A cell stacks its child blocks with padding; child dispatch selects their own layout policy. */
export function layoutDocTableCell(input: DocBlockLayoutInput): DocBlockContentLayout {
  const padding = Math.min(8, input.width / 4);
  const lines: LayoutLine[] = [];
  const boxes: RichTextBlockBox[] = [];
  let top = padding;
  input.node.content.forEach((child, index) => {
    const layout = input.layoutChild(child, index, Math.max(1, input.width - padding * 2));
    for (const line of layout.lines) lines.push({ ...line, x: line.x + padding, y: line.y + top });
    for (const box of layout.boxes ?? []) boxes.push({ ...box, x: box.x + padding, y: box.y + top });
    top += layout.height;
    if (index < input.node.content.length - 1)
      top += parseRichTextParagraphSpacing(child.attrs['spacingAfter']) ?? input.paragraphDefaults.spacingAfter;
  });
  return { lines, boxes, height: top + padding };
}
