import { SearError } from '@searsuite/sear-foundation-error';
import { RichDocNode } from './RichDocNode';
import { DocHeadingLevel, type NodeSchema } from './RichDocSchema';

/** Validates persisted rank and command input at the same schema boundary. */
export function readDocHeadingLevel(attrs: Readonly<Record<string, unknown>> | undefined): DocHeadingLevel {
  const level = attrs?.['level'];
  if (typeof level !== 'number' || !Number.isInteger(level) || level < DocHeadingLevel.H1 || level > DocHeadingLevel.H6)
    throw new SearError('Heading level must be an integer from 1 to 6.', { level });
  return level;
}

/** A paragraph-compatible semantic heading with no persisted presentation defaults. */
export class HeadingNode extends RichDocNode {
  public static readonly nodeType = 'heading';

  /** Creates a heading from a validated document schema. */
  public constructor(schema: NodeSchema) {
    super(HeadingNode.nodeType);
    readDocHeadingLevel(schema.attrs);
    this.initialize(schema);
  }
}
