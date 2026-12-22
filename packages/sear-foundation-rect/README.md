# @searsuite/sear-foundation-rect

Provides immutable rectangle geometry and intersection utilities.

[API reference](https://searsuite.com/docs/ref/#sear-foundation-rect)

## Repository

Repository: [searsuite/packages/sear-foundation-rect](https://github.com/SearSuite/searsuite/tree/main/packages/sear-foundation-rect).

`AxisChange`, `projectAxisIndex` and `projectAxisInterval` provide the common zero-based insertion and deletion projection for grid coordinates. The interval projection uses an exclusive end, preserves surviving positions and collapses fully removed intervals. `Rect` applies the same projection to its inclusive row and column bounds. Doc table anchors, Sheet rectangle OT and sparse matrix column operations consume these primitives.
