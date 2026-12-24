import { SearError } from '@searsuite/sear-foundation-error';
import { RichDocNode } from './RichDocNode';
import { DocTableCellAttribute, DocTableNodeType, type NodeSchema, type TableCellAttrs } from './RichDocSchema';

/** Built-in table cell node. */
export class TableCellNode extends RichDocNode {
  /** Persisted schema type owned by the table document feature. */
  public static readonly nodeType: `${DocTableNodeType.Cell}` = DocTableNodeType.Cell;
  /** Cell-specific persisted attributes, including optional explicit spans. */
  declare attrs: TableCellAttrs;

  /** Creates a table cell node from persisted schema. */
  constructor(schema: NodeSchema) {
    super(TableCellNode.nodeType);
    readTableCellSpan(schema.attrs);
    this.initialize(schema);
  }
}

/** Resolves a cell's logical span without writing default attributes into the document. */
export function readTableCellSpan(
  attrs?: Readonly<Record<string, unknown>>,
): Required<Pick<TableCellAttrs, DocTableCellAttribute.RowSpan | DocTableCellAttribute.ColumnSpan>> {
  return {
    [DocTableCellAttribute.RowSpan]: readSpan(attrs?.[DocTableCellAttribute.RowSpan], DocTableCellAttribute.RowSpan),
    [DocTableCellAttribute.ColumnSpan]: readSpan(
      attrs?.[DocTableCellAttribute.ColumnSpan],
      DocTableCellAttribute.ColumnSpan,
    ),
  };
}

function readSpan(value: unknown, name: DocTableCellAttribute): number {
  if (value === undefined) return 1;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new SearError(`Table cell ${name} must be a positive safe integer.`);
  }
  return value;
}
