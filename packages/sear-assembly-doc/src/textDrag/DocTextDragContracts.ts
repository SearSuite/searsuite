import { defineDocCommand, defineDocQuery } from '@searsuite/sear-assembly-commands';
import { type DocCursorPos } from '@searsuite/sear-domain-doc';
import { defineStateObservation } from '@searsuite/sear-foundation-subscription';

export interface DocTextDragProjection {
  readonly active: boolean;
  readonly dragging: boolean;
  readonly target: DocCursorPos | null;
  /** Semantic transfer requested by the host; modifiers remain view-owned. */
  readonly operation: 'move' | 'copy';
}
export const ReadDocTextDragQuery = defineDocQuery<void, DocTextDragProjection>('doc.textDrag.read');
export const DocTextDragObservation = defineStateObservation<DocTextDragProjection>('doc.textDrag');
export const BeginDocTextDragCommand = defineDocCommand<{
  position: DocCursorPos; pointer: { x: number; y: number }; operation?: DocTextDragProjection['operation'];
}>(
  'doc.textDrag.begin',
);
export const UpdateDocTextDragCommand = defineDocCommand<{
  target: DocCursorPos; pointer: { x: number; y: number }; operation?: DocTextDragProjection['operation'];
}>(
  'doc.textDrag.update',
);
export const EndDocTextDragCommand = defineDocCommand<void>('doc.textDrag.end');
export const CancelDocTextDragCommand = defineDocCommand<void>('doc.textDrag.cancel');
export const MoveDocTextSelectionCommand = defineDocCommand<{ target: DocCursorPos }>('doc.textDrag.moveSelection');
