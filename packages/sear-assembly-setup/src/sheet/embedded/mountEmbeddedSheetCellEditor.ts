import { defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { type SheetEditInput } from '@searsuite/sear-assembly-doc';
import { CellType } from '@searsuite/sear-domain-cell-types';
import { getDocumentOffset, paraText, type DocCursorPos, type RichDocNode } from '@searsuite/sear-domain-doc';
import { cloneCellMatrixElement, type SheetMatrix } from '@searsuite/sear-domain-sheet';
import { type Point, type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { deepEqual } from '@searsuite/sear-foundation-utils';
import { type CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import {
  getSheetRangePositionRect,
  sheetSelectionColors,
  type SheetRangePositionContext,
} from '@searsuite/sear-render';
import { type CoordinatePoint, type RenderContext } from '@searsuite/sear-render-context';
import {
  type SheetDocument,
  type SheetEditSession,
  type SheetEmbeddedEditor,
  type SheetPointerInput,
} from '@searsuite/sear-sheet-editor-contract';

interface CellEdit {
  readonly rect: PositionRectProps;
  readonly session: SheetEditSession;
}

/** Uses the existing Sheet cell document editor against the detached table projection. */
export function mountEmbeddedSheetCellEditor(
  editor: SheetEmbeddedEditor,
  renderContext: RenderContext,
  geometry: SheetRangePositionContext,
  cells: SheetMatrix,
  merges: CellMergeMatrix,
  onCommit: (rect: PositionRectProps) => void,
  isCommandExecuting?: () => boolean,
) {
  let active: CellEdit | undefined;

  function contains(point: CoordinatePoint): boolean {
    const rect = active?.rect;
    return (
      !!rect &&
      point.x >= rect.x &&
      point.x < rect.x + rect.width &&
      point.y >= rect.y &&
      point.y < rect.y + rect.height
    );
  }

  function finish(commit: boolean): void {
    const session = active?.session;
    if (!session) return;
    active = undefined;
    try {
      if (commit) session.commit();
      else session.cancel();
    } finally {
      session.dispose();
    }
  }

  return {
    isEditing: () => active !== undefined,
    contains,
    open(cell: Readonly<Point>, pointer?: SheetPointerInput, replace = false): boolean {
      if (active) return true;
      const merge = merges.findRange(...cell);
      const anchor = merge?.getPoint(0) ?? cell;
      const rect = getSheetRangePositionRect(anchor, merge?.getPoint(1) ?? cell, geometry);
      if (!rect) return false;
      const [row, column] = anchor;
      const original = cells.getItem(row, column);
      const document: SheetDocument =
        original?.type === CellType.RichText && Array.isArray(original.value) ? (original.value as SheetDocument) : [];
      const session = editor.createEditSession({
        renderContext,
        ...(isCommandExecuting ? { isCommandExecuting } : {}),
        defaultFontSize: defaultSheetConfig.sheetCellFontSize,
        defaultFontFamily: defaultSheetConfig.sheetCellFontFamily,
        geometry: {
          cellRect: rect,
          clipRect: rect,
          toLocalPoint: (point) => ({ x: point.x - rect.x, y: point.y - rect.y }),
          toSheetPoint: (point) => ({ x: point.x + rect.x, y: point.y + rect.y }),
        },
        documentAccessor: {
          read: () => document,
          commit: (content) => {
            if (deepEqual(document, content)) return;
            cells.addItem(row, column, {
              ...original,
              type: CellType.RichText,
              value: cloneCellMatrixElement(content),
            });
            onCommit(rect);
          },
        },
      });
      active = { rect, session };
      if (pointer) session.handlePointer(pointer);
      else if (replace) session.handleInput({ type: 'keyDown', key: 'a', ctrlKey: true });
      return true;
    },
    input(input: SheetEditInput): void {
      active?.session.handleInput(input);
    },
    pointer(input: SheetPointerInput): void {
      active?.session.handlePointer(input);
    },
    finish,
    getCaret(): CoordinatePoint | undefined {
      if (!active) return undefined;
      const cursor = active.session.getCursor()?.rect;
      return {
        x: active.rect.x + (cursor?.x ?? 4),
        y: active.rect.y + (cursor ? cursor.y + cursor.height : active.rect.height),
      };
    },
    readSelectedText(): string | null {
      if (!active) return null;
      const selection = active.session.getSelection();
      if (!selection) return null;
      const document = active.session.getDocument() as RichDocNode[];
      const anchor = getDocumentOffset(document, selection.anchor as DocCursorPos);
      const head = getDocumentOffset(document, selection.head as DocCursorPos);
      return document.map(paraText).join('\n').slice(Math.min(anchor, head), Math.max(anchor, head));
    },
    paint(context: RenderContext, cursorVisible: boolean): void {
      if (!active) return;
      const { rect, session } = active;
      context.save();
      try {
        context.beginPath();
        context.rect(rect.x, rect.y, rect.width, rect.height);
        context.clip();
        context.setFillStyle('#ffffff');
        context.fill();
        session.render(context, { cursorVisible });
        context.setStrokeStyle(sheetSelectionColors.defaultBorderColor);
        context.setLineWidth(2);
        context.strokeRect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2);
      } finally {
        context.restore();
      }
    },
  };
}
