# @searsuite/sear-render-strategy

Provides full, dirty-region, retained, and incremental rendering policies.

Canvas reuses pixels for shifted blocks when their displacement is a whole number of backing pixels at the current view and raster scales. Fractional displacements repaint the viewport and refresh the cache so repeated layout changes do not blur cached text.

[API reference](https://searsuite.com/docs/ref/#sear-render-strategy)

## Repository

Repository: [searsuite/packages/sear-render-strategy](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render-strategy).
