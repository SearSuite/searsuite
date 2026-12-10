# @searsuite/sear-render-scroll

Provides logical scrolling, axis locking, boundary feedback, and host scroller adapters.

[API reference](https://searsuite.com/docs/ref/#sear-render-scroll)

## Repository

Repository: [searsuite/packages/sear-render-scroll](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render-scroll).

Before content bounds are configured, scroll axes are unbounded. An explicit zero bound clamps that axis to zero. Shrinking bounds publishes any resulting position change so layout and painting can update immediately.
