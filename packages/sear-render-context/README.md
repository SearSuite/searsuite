# @searsuite/sear-render-context

Defines drawing contracts with Web Canvas, SVG, WebGL, and headless adapters. Circular and rounded-rectangle paths share the same unit-circle geometry. The rounded shadow painter uses shared path and alpha-compositing primitives, so drawing and clipping remain renderer-independent.

An embedded editor implements `prepare(rasterScale, rect)` to resize and return its surface. The owning render node composites that surface with the current placement and clip. The host retains and destroys the mounted editor through its local slot.

[API reference](https://searsuite.com/docs/ref/#sear-render-context)

## Repository

Repository: [searsuite/packages/sear-render-context](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render-context).
