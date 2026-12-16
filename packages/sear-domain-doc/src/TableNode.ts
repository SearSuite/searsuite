import { RichDocNode } from './RichDocNode';
import { DocTableNodeType, type NodeSchema } from './RichDocSchema';

/** Built-in table block whose rows store each spanned cell only at its top-left anchor. */
export class TableNode extends RichDocNode {
  /** Persisted schema type owned by the table document feature. */
  public static readonly nodeType: `${DocTableNodeType.Table}` = DocTableNodeType.Table;

  /** Creates a table node from persisted schema. */
  constructor(schema: NodeSchema) {
    super(TableNode.nodeType);
    this.initialize(schema);
  }
}
