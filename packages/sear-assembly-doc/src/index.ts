/**
 * Composable rich-document plugins for nodes, layout, inline styles, commands, and observations.
 *
 * @packageDocumentation
 */

/**
 * @referenceChapter 0 doc-features Compose document behavior from plugins
 * @referenceBody
 * A Doc assembly chooses plugins for paragraphs, tables, inline styles, and line layout. For example,
 * `ParagraphPlugin` handles paragraph behavior and `BoldTextStylePlugin` contributes a bold inline style.
 * The Doc plugin contracts define what those plugins receive from the editor runtime; the node and selection values
 * they act on live in `@searsuite/sear-domain-doc`.
 *
 * Import a feature plugin when composing the editor. Host controls should call its registered commands instead of
 * changing document nodes directly.
 */

/**
 * @referenceChapter 1 extension-points Choose the extension point for a Doc feature
 * @referenceBody
 * Use `DocNodeRegistry` for document node creation, `RichTextInlineStyleRegistry` for inline style behavior,
 * `RichTextLineBoxRegistry` for line layout, and `RichTextBlockFlowRegistry` for block flow. A Doc plugin registers
 * its own contributions at assembly time. `DocRuntimeExtensionRegistry` exposes editor-local capabilities needed
 * by plugins and hosts without sharing one global runtime.
 */

export * from './blockPlugin/paragraph/ParagraphCommands';
export * from './blockPlugin/paragraph/ParagraphPlugin';
export * from './blockPlugin/textBlock/DocTextBlockType';
export * from './blockPlugin/table/TablePlugin';
export { createTableAxisDimensions } from './blockPlugin/table/createTableAxisDimensions';
export { ResizeDocTableGridCommand, ReadDocTableGridSizeQuery, PreviewDocTableGridQuery, constrainDocTableGridSize, type ResizeDocTableGridInput, type DocTableGridSize, type DocTableGridSizeBounds } from './blockPlugin/table/DocTableGridResize';
export { MergeDocTableCellsCommand, UnmergeDocTableCellsCommand, ClearDocTableCellsCommand, DeleteDocTableCommand,
  ReadDocTableActionsQuery, DocTableActionRegistry, type DocTableActionDefinition, type DocTableActionTarget, type DocTableAction, type DocTableActionSelection } from './blockPlugin/table/DocTableActions';
export { InsertDocTableRowsAboveCommand, InsertDocTableRowsBelowCommand, DeleteDocTableRowsCommand, InsertDocTableColumnsLeftCommand, InsertDocTableColumnsRightCommand, DeleteDocTableColumnsCommand } from './blockPlugin/table/DocTableAxisActions';
export * from './blockPlugin/tableSheetAdapter/DocTableSheetAdapterPlugin';
export { FormatDocTableCellsCommand, ReadDocTableCellAlignmentQuery, diffDocTableCellFormat, SheetVerticalAlignment,
  type DocTableCellFormatInput, type SheetCellFill, type SheetBorderPreset, type SheetBorderStroke } from './blockPlugin/table/DocTableCellFormats';
export * from './commands/DocEditingCommands';
export * from './inlinePlugin/bold/BoldTextStylePlugin';
export * from './inlinePlugin/softBreak/SoftBreakPlugin';
export * from './inlinePlugin/softBreak/SoftBreakNode';
export * from './textDrag/DocTextDragPlugin';
export * from './textDrag/DocTextDragContracts';
export * from './inlinePlugin/fontFamily/FontFamilyTextStylePlugin';
export * from './inlinePlugin/fontSize/FontSizeTextStylePlugin';
export * from './inlinePlugin/InlineTextStylePluginBase';
export * from './inlinePlugin/italic/ItalicTextStylePlugin';
export * from './inlinePlugin/strikethrough/StrikethroughTextStylePlugin';
export * from './inlinePlugin/textColor/TextColorStylePlugin';
export * from './inlinePlugin/underline/UnderlineTextStylePlugin';
export * from './layoutPlugin/lineBox/RichTextLineBoxPlugin';
export * from './plugin/DocPluginCommandUtils';
export * from './plugin/DocPluginContracts';
export {
  DocRuntimeExtensionRegistry,
  defineDocRuntimeCapability,
  type DocRuntimeCapabilityReader,
  type DocRuntimeCapability as DocRuntimeCapabilityToken,
} from './plugin/DocRuntimeExtensionRegistry';
export * from './plugin/DocStatePluginKeys';

export * from './input/DocEditingStatePlugin';
export * from './input/lockCommittedDocEditingState';

export * from './history/DocHistoryPlugin';
export * from './input/DocNavigationPlugin';
export * from './input/DocTextPlugin';
export * from './selection/DocSelectionPlugin';

export * from './input/DocEditInput';

export * from './input/DocEditModel';
export * from './blockPlugin/heading/HeadingPlugin';

export * from './embeddedPlugin/clipboard/SheetClipboardPlugin';
export * from './embeddedPlugin/formulaReference/SheetFormulaReferencePlugin';
export * from './embeddedPlugin/SheetEmbeddedEditorPlugin';
export * from './embeddedPlugin/SheetEmbeddedEditorPluginRegistry';
export * from './embeddedPlugin/shortcut/SheetShortcutPlugin';

export * from './input/DocNavigationCommands';

export * from './input/DocCompositionPlugin';

export {
  ReadDocParagraphStyleQuery,
  DocParagraphStyleObservation,
  type DocParagraphStyleState,
} from './blockPlugin/paragraph/ParagraphStyleState';

export * from './clipboard/DocClipboardCommands';
export { DocClipboardCodecRegistry } from './clipboard/DocClipboardCodecRegistry';
export { DocClipboardPlugin } from './clipboard/DocClipboardPlugin';

export { convertDocTableToSheet, type DocTableCellAddress } from './blockPlugin/tableSheetAdapter/convertDocTableToSheet';

export { DocTableClipboardCodec } from './blockPlugin/table/DocTableClipboardCodec';
export { createDocTableFormatOwners, docTableFormatOwners, resolveDocSheetFormatAttribute } from './blockPlugin/table/DocTableFormatOwners';
export { resolveDocTableSelectionRange } from './blockPlugin/table/DocTableSelection';

export * from './blockInteraction/DocBlockInteractionRegistry';
export * from './blockInteraction/DocBlockInteractionPlugin';
export { DocBlockMovePlan, readDocRootBlockMoveRanges, type DocRootBlockRange } from './blockInteraction/DocBlockMovePlan';
export * from './blockInteraction/DocBlockEditingPlugin';
export * from './blockPlugin/list/ListPlugin';
export { ListAction } from './blockPlugin/list/ListEditing';
