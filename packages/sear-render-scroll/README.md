# @searsuite/sear-render-scroll

Provides logical scrolling, axis locking, boundary feedback, and host scroller adapters.

[API reference](https://searsuite.com/docs/ref/#sear-render-scroll)

## Route a gesture

A mounted surface injects `ScrollPlugin` into its features and scroller. Register a region with a stable key, priority, optional `contains` test and an `onScroll` callback. The callback runs the feature's viewport command and returns whether it consumed the movement. Returning `false` lets an outer region handle it. Release the registration when the feature unmounts.

`registerHorizontal` handles horizontal and Shift-wheel input inside a nested viewport. `dispatch` accepts forwarded and touch input in local view coordinates. The Web adapter distinguishes trackpad pinch from physical Control-wheel input for regions that opt into zoom. The receiving feature supplies the line and page dimensions to `scrollUnitSize`.

## Repository

Repository: [searsuite/packages/sear-render-scroll](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render-scroll).

Before content bounds are configured, scroll axes are unbounded. An explicit zero bound clamps that axis to zero. Shrinking bounds publishes any resulting position change so layout and painting can update immediately.
