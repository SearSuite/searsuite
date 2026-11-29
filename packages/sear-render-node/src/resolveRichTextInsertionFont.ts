import {
  isTextNode,
  resolveNode,
  type DocCursorPos,
  type RichDocNode,
  type RichTextInlineStyle,
  type RichTextInlineStyleRegistry,
} from '@searsuite/sear-domain-doc';
import { type RichTextRunRenderRegistry } from './RichTextRunRenderRegistry';

/** Resolves insertion typography through the same style contributions as document runs. */
export function resolveRichTextInsertionFont(input: {
  readonly font: string;
  readonly document: readonly RichDocNode[];
  readonly position: DocCursorPos;
  readonly inlineStyles: RichTextInlineStyleRegistry;
  readonly runRenderers: RichTextRunRenderRegistry;
  readonly typingStyle?: RichTextInlineStyle;
}): string {
  const node = resolveNode(input.document as RichDocNode[], input.position.path);
  const style = node && isTextNode(node) ? input.inlineStyles.readTextNodeStyle(node) : undefined;
  return input.runRenderers.resolveFont(input.font, { ...style, ...input.typingStyle });
}
