import {
  DocCursorDirection as Direction,
  DocNavigationGranularity as Granularity,
  type DocDeleteIntent,
  type DocNavigationIntent,
} from '@searsuite/sear-domain-commands';
import type { SheetDocumentInputCommandInput } from './SheetCellEditorCommands';

/** Preserve the host's editing granularity in standalone and embedded cells. */
export function sheetTextNavigation({ direction, granularity, shiftKey = false }: DocNavigationIntent): SheetDocumentInputCommandInput {
  const backward = direction === Direction.Left || direction === Direction.Up;
  if (granularity === Granularity.Word) {
    return { kind: 'wordBoundary', boundary: backward ? 'previous' : 'next', shiftKey };
  }
  if (granularity === Granularity.Line || granularity === Granularity.Document) {
    return {
      kind: granularity === Granularity.Line ? 'lineBoundary' : 'documentBoundary',
      boundary: backward ? 'start' : 'end',
      shiftKey,
    };
  }
  return { kind: 'arrow', direction, shiftKey };
}

/** Apply the same deletion unit in standalone and embedded cells. */
export function sheetTextDeletion({ direction, granularity }: DocDeleteIntent): SheetDocumentInputCommandInput {
  return { kind: 'delete', direction, byWord: granularity === Granularity.Word, byLine: granularity === Granularity.Line };
}
