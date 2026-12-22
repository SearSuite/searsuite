# @searsuite/sear-render

Composes public rendering contexts, nodes, strategies, and registries.

Sheet selection outlines use interior rectangle strokes in both standalone and embedded views. Header emphasis bars align with these strokes at the grid edge. The row, column, and corner views consume the shared header palette and native document tables use the same default palette, font and triangular select-all marker.

`SheetAxisReorderView` assembles the shared `SheetRangeDrag` controller for a host-owned structural selection. Complete-axis gestures in Sheet and native Doc tables use `AxisReorderDrag` for capture, measured insertion boundaries, edge scrolling, cancellation and release-only mutation. The host projects pointer coordinates and geometry, invalidates its guide and dispatches its own typed move command. Sheet continues to use its cursor rules and `SheetHighlightView`. Both presentations use the shared drag-guide painter.

[API reference](https://searsuite.com/docs/ref/#sear-render)

## Repository

Repository: [searsuite/packages/sear-render](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render).
