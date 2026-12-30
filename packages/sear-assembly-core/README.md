# @searsuite/sear-assembly-core

Attaches Sheet, Doc and Board presentation to independent business kernels.

`SearCoreSheet` consumes `SheetKernel` and `SearCoreDoc` consumes `DocKernel`. Both business kernels stage state and publish commits through `StateKernel` from `@searsuite/sear-domain-state`. Core delegates transactions to those kernels and subscribes to completed publications; it owns scene refreshes, derived document layout, dirty regions, painting and scroll-frame scheduling. Core stores no second document snapshot. `DocEditorLayout` derives geometry for standalone Doc and Sheet-embedded text without requiring another business kernel. A view failure is reported through platform diagnostics after the state has committed.

`SheetCommitSnapshot` and `DocCommitSnapshot` expose a publication revision and changed owner identities without exposing mutable plugin instances or state. Read-only empty pipelines do not publish another commit. Document data and local session state remain separate.

`RenderFrameScheduler` from `@searsuite/sear-foundation-platform` owns the single pending presentation callback for a visual editor. Sheet coalesces local view requests, committed body invalidations, retained overlays and viewport scroll into the same host animation frame. The committed business state and required scene geometry remain current throughout the command sequence. Canvas damage accumulates until that frame is painted. Render targets that must be ready synchronously during assembly or viewport resizing explicitly consume pending work; teardown cancels the scheduled callback.

Business plugins use neutral state, command, query and observation contracts. They have no Core or rendering dependency. Separate view extensions bind scene generation and native input to the assembled editor. Views that use `SheetPresentationContext` can run in standalone and embedded Sheet assemblies, with input dispatched by their local `ViewExtensionRegistry`. Core coordinates those views but does not add view hooks to the business plugin contract.

`SearCoreBoard` projects committed placements into the shared spatial scene using its local camera. Its editor-local view registry contributes world-space nodes, viewport backgrounds and overlays, and transient placement bounds. The core reconciles projected bounds through the same retained scene and spatial index used for committed placements. Registered resource factories select the mounted presentation of each supported placement type. Removing a resource factory releases the corresponding scene nodes and child surfaces while preserving the committed placements. The `renderBackground(frame)` and `renderOverlay(frame)` hooks return node arrays. The spatial render pass draws the background in camera-relative coordinates, then visible resources and overlays in world coordinates. Decorations stay outside the spatial hit index. Resource cards use a view-sized rounded contour for clipping, with a soft shadow painted behind the child surface. The viewport culling bounds include the shadow without changing persisted placement bounds or hit geometry.

[API reference](https://searsuite.com/docs/ref/#sear-assembly-core)

## Repository

Repository: [searsuite/packages/sear-assembly-core](https://github.com/SearSuite/searsuite/tree/main/packages/sear-assembly-core).
