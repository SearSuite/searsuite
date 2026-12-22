import {
  DocTableNodeType,
  normalizeDocForEdit,
  type DocNodeRegistry,
  type ReadonlyDocNodeSchema,
  type RichDocNode,
  type TableAxisCSR,
} from '@searsuite/sear-domain-doc';

/** A default empty paragraph has no user content. Unknown blocks and formatted content are retained. */
export function isEmptyDocTableBlock(block: ReadonlyDocNodeSchema, nodes: DocNodeRegistry): boolean {
  const text = block.content?.[0];
  return (
    block.type === nodes.requireDefaultBlockType() &&
    block.content?.length === 1 &&
    text?.type === nodes.requireDefaultTextType() &&
    text.text === '' &&
    !Object.keys(block.attrs ?? {}).length &&
    !Object.keys(text.attrs ?? {}).length
  );
}

export function createEmptyDocTableCell(nodes: DocNodeRegistry): RichDocNode {
  return nodes.create({ type: DocTableNodeType.Cell, content: normalizeDocForEdit([]) });
}

/** Projects a contiguous range of the one-row CSR axis, extending with defaults when necessary. */
export function sliceDocTableAxis(
  axis: TableAxisCSR | undefined,
  start: number,
  end: number,
): TableAxisCSR | undefined {
  if (!axis) return undefined;
  const data: number[] = [],
    indptr: number[] = [];
  axis.indptr.forEach((index, position) => {
    if (index >= start && index <= end) {
      data.push(axis.data[position]);
      indptr.push(index - start);
    }
  });
  return { ...axis, shape: [1, end - start + 1], data, indptr, indices: [0, data.length] };
}
