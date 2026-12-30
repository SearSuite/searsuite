import { type CursorPlugin, CursorToken } from '@searsuite/sear-render-cursor';
import { type SheetPointerPosition, type SheetHighlightRegistry } from '@searsuite/sear-render';
import { FormatPainterObservation } from '@searsuite/sear-plugin-format-painter';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';

/** Projects the local painter source through the existing range-decoration extension. */
export function bindSheetFormatPainterHighlight(
  highlights: SheetHighlightRegistry,
  observations: ObservationRegistry,
  cursor: CursorPlugin<SheetPointerPosition>,
): () => void {
  let releaseCursor: (() => void) | undefined;
  let source = observations.getSnapshot(FormatPainterObservation).source;
  const unregister = highlights.register({
    key: 'sheet.formatPainter.source',
    getHighlights: () =>
      source
        ? [{ start: [...source.start], end: [...source.end], stroke: '#1677ff', strokeWidth: 2, skipHit: true }]
        : [],
  });
  const unsubscribe = observations.subscribe(FormatPainterObservation, (state) => {
    source = state.source;
    if (state.mode) {
      releaseCursor ??= cursor.claim({ key: 'sheet.formatPainter', priority: 150, token: CursorToken.Copy });
    } else {
      releaseCursor?.();
      releaseCursor = undefined;
    }
    highlights.invalidate();
  });
  return () => {
    unsubscribe();
    releaseCursor?.();
    unregister();
  };
}
