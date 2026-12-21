import { defineDocQuery } from '@searsuite/sear-assembly-commands';
import { defineStateObservation } from '@searsuite/sear-foundation-subscription';
import {
  parseRichTextLineSpacing,
  parseRichTextParagraphSpacing,
  readSelectedDocTextBlocks,
  RichTextParagraphAttribute,
  type DocNodeRegistry,
  type DocTextRange,
  type RichDocNode,
  type RichTextLineSpacing,
} from '@searsuite/sear-domain-doc';

/** Paragraph overrides for the current selection, including explicit mixed-value states. */
export interface DocParagraphStyleState {
  readonly enabled: boolean;
  readonly lineSpacing: RichTextLineSpacing | null;
  readonly lineSpacingMixed: boolean;
  readonly spacingAfter: number | null;
  readonly spacingAfterMixed: boolean;
}
/** Reads paragraph-owned overrides without accessing a mutable plugin. */
export const ReadDocParagraphStyleQuery = defineDocQuery<void, DocParagraphStyleState>('doc.paragraph.readStyle');
/** Publishes selected paragraph overrides after document or selection commits. */
export const DocParagraphStyleObservation = defineStateObservation<DocParagraphStyleState>('doc.paragraph.style');

/** Projects registered selected text blocks using the same range rule as paragraph commands. */
export function readDocParagraphStyleState(
  document: RichDocNode[],
  selections: readonly DocTextRange[],
  nodes: DocNodeRegistry,
): DocParagraphStyleState {
  const blocks = selections.flatMap((selection) => readSelectedDocTextBlocks(document, selection, nodes));
  const lines = blocks.map(({ node }) => parseRichTextLineSpacing(node.attrs[RichTextParagraphAttribute.LineSpacing]));
  const after = blocks.map(({ node }) =>
    parseRichTextParagraphSpacing(node.attrs[RichTextParagraphAttribute.SpacingAfter]),
  );
  const line = lines[0] ?? null,
    spacing = after[0] ?? null;
  const lineSpacingMixed = lines.some((value) => value?.mode !== line?.mode || value?.value !== line?.value);
  const spacingAfterMixed = after.some((value) => value !== spacing);
  return {
    enabled: blocks.length > 0,
    lineSpacing: lineSpacingMixed ? null : line,
    lineSpacingMixed,
    spacingAfter: spacingAfterMixed ? null : spacing,
    spacingAfterMixed,
  };
}
