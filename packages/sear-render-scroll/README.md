# @searsuite/sear-render-scroll

Provides logical scrolling, axis locking, boundary feedback, and host scroller adapters.

[API reference](https://searsuite.com/docs/ref/#sear-render-scroll)

## Route a gesture

A mounted surface injects `ScrollPlugin` into its features and scroller. Register a region with a stable key, priority, optional `contains` test and an `onScroll` callback. The callback runs the feature's viewport command and returns whether it consumed the movement. Returning `false` lets an outer region handle it. Release the registration when the feature unmounts.

`registerHorizontal` handles horizontal and Shift-wheel input inside a nested viewport. `dispatch` accepts forwarded and touch input in local view coordinates. The Web adapter distinguishes trackpad pinch from physical Control-wheel input for regions that opt into zoom. The receiving feature supplies the line and page dimensions to `scrollUnitSize`.

## Resize a presentation

Resolve `ViewportPlugin` from the presentation container. Register `{ key, priority, current, resize }` to share one host resize observer. Supply the current host width and height to skip duplicate notifications. The callback dispatches the owning editor's resize command. Each view derives its logical dimensions from the host dimensions and zoom scale. Raster density affects backing stores only. Release the registration when the surface unmounts.

## Schedule painting

`RenderInvalidationPlugin.register({ key, priority, render })` returns a per-owner handle. Call `request()` to coalesce updates into the next presentation frame. Use `flush()` for a pending update or `renderNow()` when an embedding host must read the surface synchronously. `cancel()` removes a pending request. `dispose()` also releases the registration. Each request affects only its owner, and requests made while painting can schedule another frame.

## Change display scale

`ZoomPlugin` selects the highest-priority registered scale owner. Supply `read`, an `apply` callback that dispatches the editor's typed zoom command, and the owner's limits. A gesture may use `set(scale, anchor)`, `stepBy(1)`, `stepBy(-1)` or `reset()`. A feature binds `zoom.shortcuts` in its own shortcut scope.

The command uses `normalize(key, requested)` and publishes the scale with `publish(key)` after updating geometry. Register `source(key)` under the editor's public observation and `registerSession` for local scale restoration. Doc and Sheet keep their own layout and scroll anchoring rules.

## Repository

Repository: [searsuite/packages/sear-render-scroll](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render-scroll).

Before content bounds are configured, scroll axes are unbounded. An explicit zero bound clamps that axis to zero. Shrinking bounds publishes any resulting position change so layout and painting can update immediately.
