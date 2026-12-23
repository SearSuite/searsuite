import { DocBlockInteractionView } from './runtimePlugin/blockInteraction/DocBlockInteractionView';
import { DocClipboardView } from './runtimePlugin/clipboard/DocClipboardView';
import { DocSoftBreakView } from './runtimePlugin/softBreak/DocSoftBreakView';
import { DocTextDragView } from './runtimePlugin/textDrag/DocTextDragView';
import { DocCaretView } from './runtimePlugin/caret/DocCaretView';
import { DocCompositionView } from './runtimePlugin/composition/DocCompositionView';
import { DocTextInputView } from './runtimePlugin/textInput/DocTextInputView';
import { DocSelectionView } from './runtimePlugin/selection/DocSelectionView';
import { DocContentView } from './runtimePlugin/contentRender/DocContentView';
import { DocTextStyleView } from './DocTextStyleView';
import { DocTableSizeView } from './runtimePlugin/table/DocTableSizeView';
import { DocTableView } from './runtimePlugin/table/DocTableView';
export * from './runtimePlugin/caret/DocCaretView';
export * from './runtimePlugin/composition/DocCompositionView';
export * from './runtimePlugin/textInput/DocTextInputView';
export * from './runtimePlugin/selection/DocSelectionView';
export * from './runtimePlugin/contentRender/DocContentView';
export * from './runtimePlugin/debugOverlay/DocDebugOverlayView';
export { DocTextStyleView } from './DocTextStyleView';
/** Native input and scene contributions, independent of document state plugins. */
export const DefaultDocViews = [
  DocCompositionView,
  DocTextInputView,
  DocClipboardView,
  DocBlockInteractionView,
  DocSoftBreakView,
  DocTableSizeView,
  DocTextDragView,
  DocSelectionView,
  DocCaretView,
  DocTextStyleView,
  DocTableView,
  DocContentView,
] as const;

export { DocClipboardView } from './runtimePlugin/clipboard/DocClipboardView';
export { DocSoftBreakView } from './runtimePlugin/softBreak/DocSoftBreakView';
export { DocTextDragView } from './runtimePlugin/textDrag/DocTextDragView';
export { DocTableSizeView } from './runtimePlugin/table/DocTableSizeView';
export { DocTableView } from './runtimePlugin/table/DocTableView';

/** Drawing contributions shared by standalone and embedded document presentations. */
export const DefaultDocRenderViews = [DocSoftBreakView, DocTextStyleView, DocTableView, DocContentView] as const;

export { DocBlockInteractionView } from './runtimePlugin/blockInteraction/DocBlockInteractionView';
