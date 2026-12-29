# @searsuite/sear-render-node

Editor views return ordered `RenderNode` instances. A `ViewportOverlayNode` holds layers of nodes and an optional offset. The renderer clips each layer in parent coordinates before applying its translation. Layers borrow nodes from their source scene, so an embedded Sheet can reuse its cells and keep sticky headers stationary without reparenting them. Passive children use `skipHit` and do not allocate hit colors.

`RichTextBlockNode` and `FixBoxNode` share interior border strips through `borderEdges`. Adjacent cells each own specific edges to avoid doubled strokes. Sheet and native document tables share the `SheetCornerNode` marker, header style, font metrics and `HorizontalScrollbarNode`. The `borderWidthInViewUnits` option keeps borders visually uniform under zoom.

`CircleNode` provides round resize handles for document tables and Board selections. `RectOutlineNode` batches exact outlines, while `DotGridNode` draws a bounded lattice one row at a time.

`BlockManager.measureInline()` shapes one inline leaf, and `add(node, chars)` accepts a paragraph's already dispatched inline chars. The paragraph still performs shared bidirectional resolution, wrapping and line-box measurement across all leaves.

Provides retained scene nodes, rich-text render registries, and spatial indexes.

`FixBoxNode` accepts `strokeInside` to keep rectangular strokes within the node bounds while preserving the logical scene geometry and fill area. The Sheet selection view uses this option so the full outline remains visible at grid and viewport boundaries.

`FixBoxNode` also accepts `borderEdges` and `borderWidthInViewUnits` for owned interior grid borders through the same painter used by `RichTextBlockNode`. Embedded Sheet tables use this policy to keep shared cell edges one view unit wide at every Doc zoom.

Rich-text blocks can contribute `getSelectionMaskGaps()` from their visible grid geometry. Structural selection highlights marked `preserveGridLines` retain their fill and exclude these grid-line regions in the selection overlay. The exposed grid lines receive a lightening pass after the selected content is painted.

`FrameDirtyTracker` retains all distinct damaged bounds until the frame consumes them. Repeated marks with identical geometry are recorded once, even when several view or scene replacements contribute the same region.

[API reference](https://searsuite.com/docs/ref/#sear-render-node)

## Repository

Repository: [searsuite/packages/sear-render-node](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render-node).

Rich-text layout resolves Unicode bidirectional embedding levels across styled leaves, wraps logical graphemes, and assigns visual positions per line. Painting, caret mapping, hit testing and selection use those same positions. Directional shaping stays behind `TextShaper`; no document data is reordered.
