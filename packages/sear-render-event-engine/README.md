# @searsuite/sear-render-event-engine

Provides hit testing and render-node event propagation. `ViewExtensionRegistry.dispatchInput` forwards hit-tested events to registered views in input registration order, with `false` stopping propagation. Both standalone and embedded Sheet presentations use this dispatcher.

The Sheet host attaches render-context listeners during view initialization. Doc uses the engine for scene hit layers and samples its surface through a single `PointerPlugin` input adapter. Document features register handlers on the injected plugin and receive immutable positions in surface coordinates.

[API reference](https://searsuite.com/docs/ref/#sear-render-event-engine)

## Repository

Repository: [searsuite/packages/sear-render-event-engine](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render-event-engine).
