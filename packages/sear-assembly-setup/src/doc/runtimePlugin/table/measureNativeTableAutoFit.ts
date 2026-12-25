import { type ConfigEngine } from '@searsuite/sear-assembly-config';
import { type DocNodeRegistry } from '@searsuite/sear-domain-doc';
import { SheetResizeAxis, type SheetDimensionResizeInput } from '@searsuite/sear-plugin-resize';
import { type DocBlockLayoutRegistry } from '../../DocBlockLayoutRegistry';
import { type DocTextLayoutMeasurer } from '../../DocTextLayoutMeasurer';
import { createDocFontDescriptor } from '../../createDocFontDescriptor';
import { type NativeDocTableFrame } from './NativeDocTableInteraction';
import { nativeDocTableCellPadding, nativeDocTableDefaultRowHeight } from './layoutDocTable';

/** Auto-fit measures native rich-text content, including the actual space shared by merged anchors. */
export function measureNativeTableAutoFit(
  frame: NativeDocTableFrame,
  axis: SheetResizeAxis,
  indices: readonly number[],
  layouts: DocBlockLayoutRegistry,
  textLayouts: DocTextLayoutMeasurer,
  config: ConfigEngine,
  nodes: DocNodeRegistry,
): SheetDimensionResizeInput[] {
  if (!indices.length) return [];
  const defaults = config.getDefaultConfig();
  const paragraphDefaults = {
    lineSpacing: { mode: 'multiple' as const, value: defaults.docLineHeightMultiplier },
    spacingAfter: defaults.docParagraphSpacingAfter,
  };
  const measurement = textLayouts.createSession(createDocFontDescriptor(defaults), paragraphDefaults);
  const rowAxis = axis === SheetResizeAxis.Row;
  const boundaries = rowAxis ? frame.geometry.rowBoundaries : frame.geometry.columnBoundaries;
  const targets = new Map(
    indices.map((index) => [index, rowAxis ? nativeDocTableDefaultRowHeight : nativeDocTableCellPadding * 2]),
  );
  for (const { cells } of frame.geometry.grid.rows) {
    for (const cell of cells) {
      const start = rowAxis ? cell.row : cell.start;
      const end = rowAxis ? cell.endRow : cell.end;
      const selected: number[] = [];
      for (let index = Math.max(start, indices[0]); index < end && index <= indices[indices.length - 1]; index++) {
        if (targets.has(index)) selected.push(index);
      }
      if (!selected.length) continue;
      const node = frame.table.content[cell.row].content[cell.childIndex];
      const width = frame.geometry.columnBoundaries[cell.end] - frame.geometry.columnBoundaries[cell.start];
      // A nested table retains the width available to its enclosing cell; ordinary text is measured unwrapped for columns.
      const wrapWidth =
        rowAxis || node.content.some((child) => !nodes.textBlock(child.type))
          ? width
          : Number.MAX_SAFE_INTEGER;
      const measured = layouts.layout({
        node,
        path: [frame.block.index, cell.row, cell.childIndex],
        width: wrapWidth,
        paragraphDefaults,
        ...measurement,
      });
      const lineWidth = measured.lines.reduce(
        (max, line) =>
          Math.max(max, line.x + line.chars.reduce((sum, char) => sum + char.width, 0) + nativeDocTableCellPadding),
        0,
      );
      const contentWidth = (measured.boxes ?? []).reduce(
        (max, box) => Math.max(max, box.x + box.width + nativeDocTableCellPadding),
        lineWidth,
      );
      const desiredSize = rowAxis ? measured.height : contentWidth;
      // Keep unselected axes in a merged region at their measured sizes. Distribute the remaining space among the selected axes.
      const selectedSize = selected.reduce((sum, index) => sum + boundaries[index + 1] - boundaries[index], 0);
      const fixedSize = boundaries[end] - boundaries[start] - selectedSize;
      const requestedSize = Math.ceil((desiredSize - fixedSize) / selected.length);
      for (const index of selected) targets.set(index, Math.max(targets.get(index) ?? 0, requestedSize));
    }
  }
  return [...targets].map(([index, size]) => ({
    index,
    size,
    previousSize: boundaries[index + 1] - boundaries[index],
  }));
}
