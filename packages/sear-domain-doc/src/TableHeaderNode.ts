import { RichDocNode } from './RichDocNode';
import { type NodeSchema } from './RichDocSchema';

/** Built-in header row in a rich-document table. */
export class TableHeaderNode extends RichDocNode {
  public static readonly nodeType = 'tableHeader';

  constructor(schema: NodeSchema) {
    super(TableHeaderNode.nodeType);
    this.initialize(schema);
  }
}
