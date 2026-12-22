# @searsuite/sear-render

Composes public rendering contexts, nodes, strategies, and registries.

Sheet selection outlines use interior rectangle strokes in both standalone and embedded views. Header emphasis bars align with these strokes at the grid edge. The row, column, and corner views consume the shared header palette and native document tables use the same default palette, font and triangular select-all marker.

`SheetAxisReorderView` assembles the shared `SheetRangeDrag` controller for a host-owned structural selection. The controller accepts an axis-only scope and uses the same cursor rules, pointer capture, insertion boundary calculation and highlight registry as the standalone Sheet. `SheetHighlightView` paints the guide. The move commands remain the interaction's typed write boundary.

[API reference](https://searsuite.com/docs/ref/#sear-render)

## Repository

Repository: [searsuite/packages/sear-render](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render).
