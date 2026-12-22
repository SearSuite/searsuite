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
  return axis && projectDocTableAxis(axis, end - start + 1,
    (index) => index >= start && index <= end ? index - start : undefined);
}

/** Reindexes stored overrides in the one-row CSR without expanding implicit dimensions. */
export function projectDocTableAxis(
  axis: TableAxisCSR,
  count: number,
  project: (index: number) => number | undefined,
): TableAxisCSR {
  const data: number[] = [];
  const indptr: number[] = [];
  axis.indptr.forEach((index, position) => {
    const target = project(index);
    if (target !== undefined && target >= 0 && target < count) {
      data.push(axis.data[position]);
      indptr.push(target);
    }
  });
  return { ...axis, shape: [1, count], data, indptr, indices: [0, data.length] };
}
