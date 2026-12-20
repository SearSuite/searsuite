# @searsuite/sear-render-node

`RichTextBlockNode` paints optional block-local boxes before its rich-text lines. Box `borderEdges` flags select which sides are painted, allowing adjacent boxes to share one border. Owned edges use full-length interior filled strips so row and column joins stay connected without doubled strokes; boxes without edge flags retain the complete inset rectangle stroke. Native table headers reuse `paintRichTextBoxBorder` with the body grid’s edge ownership. Sheet and native table headers share `defaultSheetHeaderStyle`, `createSheetCellFont`, centered baseline measurement, and the `paintSheetCornerMarker` triangular glyph. `borderWidthInViewUnits` is converted using the current view scale to keep these lines visually uniform when zooming. Box backgrounds and borders use the abstract `RenderContext`, so compound document blocks share the same retained scene and rendering backends as paragraphs.

`BlockManager.measureInline()` shapes one inline leaf, and `add(node, chars)` accepts a paragraph's already dispatched inline chars. The paragraph still performs shared bidirectional resolution, wrapping and line-box measurement across all leaves.

Provides retained scene nodes, rich-text render registries, and spatial indexes.

`FixBoxNode` accepts `strokeInside` to keep rectangular strokes within the node bounds while preserving the logical scene geometry and fill area. The Sheet selection view uses this option so the full outline remains visible at grid and viewport boundaries.

[API reference](https://searsuite.com/docs/ref/#sear-render-node)

## Repository

Repository: [searsuite/packages/sear-render-node](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render-node).

Rich-text layout resolves Unicode bidirectional embedding levels across styled leaves, wraps logical graphemes, and assigns visual positions per line. Painting, caret mapping, hit testing and selection use those same positions. Directional shaping stays behind `TextShaper`; no document data is reordered.
