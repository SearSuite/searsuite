import { RichDocNode } from './RichDocNode';
import { DocTableNodeType, type NodeSchema, type TableAttrs } from './RichDocSchema';

/** Built-in table block whose rows store each spanned cell only at its top-left anchor. */
export class TableNode extends RichDocNode {
  /** Persisted schema type owned by the table document feature. */
  public static readonly nodeType: `${DocTableNodeType.Table}` = DocTableNodeType.Table;
  /** Table-specific persisted attributes, including optional explicit row and column sizes. */
  declare attrs: TableAttrs;

  /** Creates a table node from persisted schema. */
  constructor(schema: NodeSchema) {
    super(TableNode.nodeType);
    this.initialize(schema);
  }
}
