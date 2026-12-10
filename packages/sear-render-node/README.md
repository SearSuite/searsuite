# @searsuite/sear-render-node

Provides retained scene nodes, rich-text render registries, and spatial indexes.

[API reference](https://searsuite.com/docs/ref/#sear-render-node)

## Repository

Repository: [searsuite/packages/sear-render-node](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render-node).

Rich-text layout resolves Unicode bidirectional embedding levels across styled leaves, wraps logical graphemes, and assigns visual positions per line. Painting, caret mapping, hit testing and selection use those same positions. Directional shaping stays behind `TextShaper`; no document data is reordered.
