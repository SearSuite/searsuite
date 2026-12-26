import { RichDocNode } from './RichDocNode';
import { DocListNodeType, type NodeSchema } from './RichDocSchema';

/** An item moves with its text blocks and all descendant lists. */
export class ListItemNode extends RichDocNode {
  /** Stable persisted type. */
  public static readonly nodeType = DocListNodeType.Item;
  /** Hydrates the item using the same schema path as other containers. */
  public constructor(schema: NodeSchema) {
    super(ListItemNode.nodeType);
    this.initialize(schema);
  }
}
