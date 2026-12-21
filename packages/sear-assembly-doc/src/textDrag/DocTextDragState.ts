import { type DocCursorPos, type DocTextRange } from '@searsuite/sear-domain-doc';
import { type DocTextClipboardSelection } from '@searsuite/sear-domain-doc';
import { type DocTextDragProjection } from './DocTextDragContracts';

export interface DragState extends DocTextDragProjection {
  readonly source?: DocTextClipboardSelection;
  readonly selection?: DocTextRange;
  readonly position?: DocCursorPos;
  readonly origin?: { readonly x: number; readonly y: number };
}
export const idle: DragState = { active: false, dragging: false, target: null, operation: 'move' };
