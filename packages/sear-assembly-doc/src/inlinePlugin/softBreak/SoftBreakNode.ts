import { RichDocNode, type Schema } from '@searsuite/sear-domain-doc';

/** Persisted inline break atom; its logical text representation is exactly one newline. */
export class SoftBreakNode extends RichDocNode {
  public static readonly nodeType = 'softBreak';
  public readonly text = '\n';
  public constructor(schema: Schema) {
    super(SoftBreakNode.nodeType);
    this.initialize(schema);
  }
}
