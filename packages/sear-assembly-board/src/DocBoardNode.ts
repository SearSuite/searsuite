import { RichDocNode, type NodeSchema } from '@searsuite/sear-domain-doc';
import { BoardNodeType } from '@searsuite/sear-domain-board';
import { SearError } from '@searsuite/sear-foundation-error';

export interface DocBoardAttrs extends Record<string, unknown> {
  readonly resourceId: string;
  readonly width: number;
  readonly height: number;
}

/** A document block referencing a separate Board resource and its frame. */
export class DocBoardNode extends RichDocNode {
  public static readonly nodeType = BoardNodeType.Board;
  declare attrs: DocBoardAttrs;

  public constructor(schema: NodeSchema) {
    super(DocBoardNode.nodeType);
    this.initialize(schema);
    readDocBoardAttrs(this);
    if (this.content.length) throw new SearError('A Board reference block cannot contain document children.');
  }
}

/** Validates the persistent block without accessing any presentation. */
export function readDocBoardAttrs(node: RichDocNode): DocBoardAttrs {
  const { resourceId, width, height } = node.attrs;
  if (
    typeof resourceId !== 'string' ||
    !resourceId.trim() ||
    typeof width !== 'number' ||
    !Number.isFinite(width) ||
    width <= 0 ||
    typeof height !== 'number' ||
    !Number.isFinite(height) ||
    height <= 0
  )
    throw new SearError('Invalid Doc Board block attributes.', { attrs: node.attrs });
  return { resourceId, width, height };
}
