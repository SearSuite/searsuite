/**
 * Rich-document nodes, selections, schema helpers, inline styles, and layout contracts.
 *
 * @packageDocumentation
 */

/**
 * @referenceChapter 0 document-tree Read and create the document tree
 * @referenceBody
 * A rich document is a tree of `RichDocNode` values. Paragraphs, text runs, tables, rows, and cells are node types
 * in that tree. `DocNodeRegistry` creates nodes from schema data; `Schema`, `NodeSchema`, and the node guards describe which
 * shapes the runtime accepts. Use the built-in node types when reading or constructing document content, then add
 * custom node behavior through the registry used by your Doc assembly.
 *
 * The tree is document data. Layout measurements and painted nodes are computed later by the editor and render
 * packages, so storing a document does not require a visual host.
 */

/**
 * @referenceChapter 1 selections Address document selections
 * @referenceBody
 * `DocSelectionState` holds typed selection contributions, their gesture groups and a primary logical anchor and head.
 * Text ranges use `DocCursorPos` paths and UTF-16 offsets. Block intervals and logical table rectangles address
 * other document regions through the same collection. Commands consume selections through the editor-local
 * `DocSelectionRegistry`, which maps selections through document transactions and resolves semantic edit targets.
 * `DocTextRange` is the local coordinate pair for text operations. Renderers use the layout contracts for geometry.
 */

export * from './ApplyInlineTextStylePropertyMutation';
export * from './applyTextAttributeRanges';
export * from './BuiltinDocNodes';
export * from './HeadingNode';
export * from './cloneRichDocument';
export * from './DocNodeId';
export * from './DocNodeRegistry';
export * from './DocTextRange';
export * from './DocSelectionState';
export * from './DocTextFlow';
export * from './LayoutUtils';
export * from './ParagraphNode';
export * from './RichDocNode';
export * from './RichDocNodeGuards';
export * from './RichDocSchema';
export * from './RichTextBlockFlowRegistry';
export * from './RichTextInlineStyleRegistry';
export * from './RichTextLayout';
export * from './RichTextLineBoxRegistry';
export * from './RichTextParagraphLayout';
export * from './RichTextStyleUtils';
export * from './TableCellNode';
export * from './DocTableGrid';
export * from './TableHeaderNode';
export * from './TableNode';
export * from './TableRowNode';
export * from './TextNode';

/** Public contract for TextSelection. */
export interface TextSelection {
  anchor: (number | string)[];
  head: (number | string)[];
}

export { applyRichTextFormat, captureRichTextFormat } from './RichTextFormatTransfer';
export { segmentTextGraphemes, type TextGraphemeRange } from './TextGraphemeRange';

export * from './DocNavigationGeometry';
export * from './DocNavigationSnapshot';
export * from './lockLayoutSnapshot';

export * from './DocSelectedTextBlocks';

export * from './TextWordRange';

export * from './DocClipboardFragment';

export * from './InlineStyleState';
export * from './DocSelectionRegistry';
export * from './resolveDocSelectionGesture';
export * from './DocSelectionTargets';

export * from './readDocTextClipboardSelection';
export * from './ListNode';
export * from './ListItemNode';
