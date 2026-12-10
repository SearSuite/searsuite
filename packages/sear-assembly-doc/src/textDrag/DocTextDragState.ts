import { type DocCursorPos, type DocSelection } from '@searsuite/sear-domain-doc';
import { type DocClipboardSelection } from '../clipboard/readDocClipboardSelection';
import { type DocTextDragProjection } from './DocTextDragContracts';

export interface DragState extends DocTextDragProjection {
  readonly source?: DocClipboardSelection;
  readonly selection?: DocSelection;
  readonly position?: DocCursorPos;
  readonly origin?: { readonly x: number; readonly y: number };
}
export const idle: DragState = { active: false, dragging: false, target: null, operation: 'move' };
