import { defineSheetCommand } from '@searsuite/sear-assembly-commands';
import { type PointerCapturePoint } from '@searsuite/sear-render-input';
import { AxisReorderDragAction, type AxisReorderDragInput } from './AxisReorderDrag';

/** Canonical phases of a local range-border gesture. */
export const SheetRangeDragAction = {
  Begin: 'begin',
  FillBegin: 'fill-begin',
  ...AxisReorderDragAction,
} as const;

/** Portable inputs for one local gesture, never persisted as document state. */
export type SheetRangeDragInput =
  | { readonly action: typeof SheetRangeDragAction.Begin; readonly point: PointerCapturePoint }
  | { readonly action: typeof SheetRangeDragAction.FillBegin; readonly point: PointerCapturePoint }
  | AxisReorderDragInput;

export const HandleSheetRangeDragCommand = defineSheetCommand<SheetRangeDragInput>('sheet.selection.rangeDrag');
