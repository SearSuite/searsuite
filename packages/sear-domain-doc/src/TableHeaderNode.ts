import { RichDocNode } from './RichDocNode';
import { DocTableNodeType, type NodeSchema } from './RichDocSchema';

/** Built-in header row in a rich-document table. */
export class TableHeaderNode extends RichDocNode {
  public static readonly nodeType: `${DocTableNodeType.HeaderRow}` = DocTableNodeType.HeaderRow;

  constructor(schema: NodeSchema) {
    super(TableHeaderNode.nodeType);
    this.initialize(schema);
  }
}
