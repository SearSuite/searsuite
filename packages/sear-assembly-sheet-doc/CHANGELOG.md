# @searsuite/sear-assembly-sheet-doc

## 0.0.9

### Patch Changes

- Refresh copyright notices and publish updated internal dependency versions.
- Updated dependencies
- Updated dependencies
  - @searsuite/sear-assembly-core@0.0.9
  - @searsuite/sear-assembly-doc@0.0.9
  - @searsuite/sear-domain-doc@0.0.9
  - @searsuite/sear-render-context@0.0.9
  - @searsuite/sear-render-node@0.0.9
  - @searsuite/sear-foundation-rect@0.0.4
  - @searsuite/sear-assembly-plugin@0.0.9
  - @searsuite/sear-domain-doc-schema@0.0.8
  - @searsuite/sear-domain-editor@0.0.9
  - @searsuite/sear-foundation-error@0.0.3
  - @searsuite/sear-foundation-subscription@0.0.9
  - @searsuite/sear-render-metrics@0.0.9
  - @searsuite/sear-sheet-editor-contract@0.0.9

## 0.0.8

### Patch Changes

- Reuse table geometry and selection rendering, reflow documents on zoom, scope input and preserve grid lines within block selections. Breaking: use the updated editor capabilities and cell projection commands.
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @searsuite/sear-assembly-plugin@0.0.8
  - @searsuite/sear-foundation-subscription@0.0.8
  - @searsuite/sear-render-context@0.0.8
  - @searsuite/sear-render-metrics@0.0.8
  - @searsuite/sear-sheet-editor-contract@0.0.8
  - @searsuite/sear-assembly-doc@0.0.8
  - @searsuite/sear-domain-doc@0.0.8
  - @searsuite/sear-domain-editor@0.0.8
  - @searsuite/sear-assembly-core@0.0.8
  - @searsuite/sear-foundation-rect@0.0.3
  - @searsuite/sear-render-node@0.0.8

## 0.0.7

### Patch Changes

- - feat(editor)!: support sparse table dimensions and consolidate shared editor infrastructure
  - refactor(doc): reuse shared Sheet cell editing architecture for embedded tables
  - refactor(core)!: replace feature-specific dispatch with registered capabilities
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @searsuite/sear-render-context@0.0.7
  - @searsuite/sear-render-metrics@0.0.7
  - @searsuite/sear-assembly-core@0.0.7
  - @searsuite/sear-assembly-doc@0.0.7
  - @searsuite/sear-assembly-plugin@0.0.7
  - @searsuite/sear-domain-doc-schema@0.0.7
  - @searsuite/sear-domain-doc@0.0.7
  - @searsuite/sear-domain-editor@0.0.7
  - @searsuite/sear-foundation-subscription@0.0.7
  - @searsuite/sear-render-node@0.0.7
  - @searsuite/sear-sheet-editor-contract@0.0.7

## 0.0.6

### Patch Changes

- Update runtime dependencies for document editing and spreadsheet rendering.
- Updated dependencies
  - @searsuite/sear-assembly-core@0.0.6
  - @searsuite/sear-assembly-plugin@0.0.6
  - @searsuite/sear-render-context@0.0.6
  - @searsuite/sear-render-metrics@0.0.6
  - @searsuite/sear-sheet-editor-contract@0.0.6
  - @searsuite/sear-assembly-doc@0.0.6
  - @searsuite/sear-domain-doc@0.0.6
  - @searsuite/sear-domain-editor@0.0.6
  - @searsuite/sear-render-node@0.0.6

## 0.0.5

### Patch Changes

- Updated dependencies
  - @searsuite/sear-domain-doc@0.0.5
  - @searsuite/sear-domain-editor@0.0.5
  - @searsuite/sear-render-node@0.0.5
  - @searsuite/sear-assembly-core@0.0.5
  - @searsuite/sear-assembly-doc@0.0.5
  - @searsuite/sear-render-metrics@0.0.5
  - @searsuite/sear-sheet-editor-contract@0.0.5
  - @searsuite/sear-assembly-plugin@0.0.5
  - @searsuite/sear-render-context@0.0.5

## 0.0.4

### Patch Changes

- Update the editor runtime and its dependencies for range summaries, incremental viewport rendering, cell text styles, and formula evaluation. Breaking changes include consolidated foundation utility exports and standardized runtime errors.
- Updated dependencies
  - @searsuite/sear-assembly-core@0.0.4
  - @searsuite/sear-assembly-doc@0.0.4
  - @searsuite/sear-assembly-plugin@0.0.4
  - @searsuite/sear-domain-doc@0.0.4
  - @searsuite/sear-domain-editor@0.0.4
  - @searsuite/sear-render-context@0.0.4
  - @searsuite/sear-render-metrics@0.0.4
  - @searsuite/sear-render-node@0.0.4
  - @searsuite/sear-sheet-editor-contract@0.0.4

## 0.0.3

### Patch Changes

- Separate document and spreadsheet business kernels from presentation.

  Add the independent document kernel and Headless document entry, share business assembly between visual and Headless hosts, isolate editor-local node registrations, and make collaboration and toolbars optional. Embedded document presentation shares the pure layout service without creating a second business runtime.

  Breaking changes: document node registration is editor-local; visual documents require an event registrar; Core document snapshot load/export APIs are replaced by business commands and queries. Update dependent packages to consume the same contracts.

- Updated dependencies
  - @searsuite/sear-assembly-core@0.0.3
  - @searsuite/sear-assembly-doc@0.0.3
  - @searsuite/sear-assembly-plugin@0.0.3
  - @searsuite/sear-domain-doc@0.0.3
  - @searsuite/sear-domain-editor@0.0.3
  - @searsuite/sear-render-context@0.0.3
  - @searsuite/sear-render-metrics@0.0.3
  - @searsuite/sear-render-node@0.0.3
  - @searsuite/sear-sheet-editor-contract@0.0.3

## 0.0.2

### Patch Changes

- Release the independent Sheet and Workbook kernels with commands, queries, and observations. Separate business plugins from rendering and input views, update embedded document assembly, and fix editing, selection, formula navigation, and input regressions.

  Breaking API change: use the new Sheet state, Sheet kernel, Workbook kernel, and Sheet document assembly entry points. Presentation contributions use viewExtensions separately from business plugins. Header highlighting and zoom now belong to rendering views.

- Updated dependencies
- Updated dependencies [611cd7b]
  - @searsuite/sear-assembly-core@0.0.2
  - @searsuite/sear-assembly-doc@0.0.2
  - @searsuite/sear-assembly-plugin@0.0.2
  - @searsuite/sear-domain-doc@0.0.2
  - @searsuite/sear-domain-doc-schema@0.0.2
  - @searsuite/sear-domain-editor@0.0.2
  - @searsuite/sear-foundation-error@0.0.2
  - @searsuite/sear-foundation-rect@0.0.2
  - @searsuite/sear-foundation-subscription@0.0.2
  - @searsuite/sear-render-context@0.0.2
  - @searsuite/sear-render-event-engine@0.0.2
  - @searsuite/sear-render-metrics@0.0.2
  - @searsuite/sear-render-node@0.0.2
  - @searsuite/sear-sheet-editor-contract@0.0.2
