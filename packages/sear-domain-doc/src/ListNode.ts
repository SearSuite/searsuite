import { RichDocNode } from './RichDocNode';
import { DocListKind, DocListNodeType, type NodeSchema } from './RichDocSchema';
import { SearError } from '@searsuite/sear-foundation-error';

/** A sibling sequence. Ordinals are derived, never stored on the items. */
export class ListNode extends RichDocNode {
  /** Stable persisted type. */
  public static readonly nodeType = DocListNodeType.List;
  /** Hydrates a list and validates its numbering metadata. */
  public constructor(schema: NodeSchema) {
    super(ListNode.nodeType);
    const { kind, start } = schema.attrs ?? {};
    if (!Object.values(DocListKind).includes(kind) ||
      (start !== undefined && (!Number.isSafeInteger(start) || start < 1 || kind !== DocListKind.Ordered)))
      throw new SearError('Invalid list style or starting ordinal.', { kind, start });
    this.initialize(schema);
  }
}
