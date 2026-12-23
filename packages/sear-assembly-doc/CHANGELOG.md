# @searsuite/sear-assembly-doc

## 0.0.9

### Patch Changes

- Integrate the new Board runtime and shared transaction architecture, support native document table row and column editing, resizing and reordering, and improve shared Sheet axis reordering and rendering.
- Refresh copyright notices and publish updated internal dependency versions.
- Updated dependencies
- Updated dependencies
  - @searsuite/sear-assembly-commands@0.0.9
  - @searsuite/sear-domain-doc@0.0.9
  - @searsuite/sear-domain-ot@0.0.9
  - @searsuite/sear-domain-matrix@0.0.9
  - @searsuite/sear-foundation-rect@0.0.4
  - @searsuite/sear-plugin-cell-merge@0.0.9
  - @searsuite/sear-assembly-plugin@0.0.9
  - @searsuite/sear-assembly-config@0.0.9
  - @searsuite/sear-domain-cell-types@0.0.9
  - @searsuite/sear-domain-commands@0.0.9
  - @searsuite/sear-domain-doc-schema@0.0.8
  - @searsuite/sear-domain-sheet@0.0.9
  - @searsuite/sear-domain-transaction@0.0.9
  - @searsuite/sear-foundation-common@0.0.8
  - @searsuite/sear-foundation-di@0.0.3
  - @searsuite/sear-foundation-error@0.0.3
  - @searsuite/sear-foundation-platform@0.0.9
  - @searsuite/sear-foundation-subscription@0.0.9

## 0.0.8

### Patch Changes

- Add native table selection, resizing, auto-fit, merge, unmerge and clear actions, with Sheet-range clipboard integration. Breaking: Doc text, block and table selections now use the unified selection state and registry; update consumers of the former selection and clipboard contracts.
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @searsuite/sear-assembly-commands@0.0.8
  - @searsuite/sear-assembly-config@0.0.8
  - @searsuite/sear-assembly-plugin@0.0.8
  - @searsuite/sear-domain-cell-types@0.0.8
  - @searsuite/sear-domain-ot@0.0.8
  - @searsuite/sear-domain-sheet@0.0.8
  - @searsuite/sear-domain-transaction@0.0.8
  - @searsuite/sear-foundation-subscription@0.0.8
  - @searsuite/sear-plugin-cell-merge@0.0.8
  - @searsuite/sear-domain-commands@0.0.8
  - @searsuite/sear-domain-doc@0.0.8
  - @searsuite/sear-foundation-platform@0.0.8
  - @searsuite/sear-foundation-rect@0.0.3

## 0.0.7

### Patch Changes

- - feat(editor)!: support embedded Sheet resizing and unify plugin extension contracts
  - feat(editor): render sparse table dimensions and fix selection outline clipping
  - feat(editor)!: support sparse table dimensions and consolidate shared editor infrastructure
  - feat(doc)!: add bidirectional incremental sync for embedded Sheet tables
  - refactor(core)!: replace feature-specific dispatch with registered capabilities
  - refactor(doc)!: derive repaint and reflow from plugin declarations
  - feat(doc): support Sheet-backed table rendering via dependency injection
  - feat(doc): add command to convert tables to Sheet matrices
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
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @searsuite/sear-domain-ot@0.0.7
  - @searsuite/sear-domain-transaction@0.0.7
  - @searsuite/sear-assembly-commands@0.0.7
  - @searsuite/sear-assembly-config@0.0.7
  - @searsuite/sear-assembly-plugin@0.0.7
  - @searsuite/sear-domain-cell-types@0.0.7
  - @searsuite/sear-domain-commands@0.0.7
  - @searsuite/sear-domain-doc-schema@0.0.7
  - @searsuite/sear-domain-doc@0.0.7
  - @searsuite/sear-domain-sheet@0.0.7
  - @searsuite/sear-foundation-common@0.0.7
  - @searsuite/sear-foundation-platform@0.0.7
  - @searsuite/sear-foundation-subscription@0.0.7
  - @searsuite/sear-plugin-cell-merge@0.0.7

## 0.0.6

### Patch Changes

- Add document zoom and improve table borders, cursor placement, layout reuse and undo performance in large documents.
- Updated dependencies
  - @searsuite/sear-assembly-commands@0.0.6
  - @searsuite/sear-assembly-plugin@0.0.6
  - @searsuite/sear-foundation-common@0.0.5
  - @searsuite/sear-assembly-config@0.0.6
  - @searsuite/sear-domain-transaction@0.0.5
  - @searsuite/sear-domain-doc@0.0.6
  - @searsuite/sear-domain-commands@0.0.6
  - @searsuite/sear-domain-ot@0.0.3

## 0.0.5

### Patch Changes

- Updated dependencies
  - @searsuite/sear-domain-doc@0.0.5
  - @searsuite/sear-domain-commands@0.0.5
  - @searsuite/sear-assembly-plugin@0.0.5
  - @searsuite/sear-assembly-commands@0.0.5
  - @searsuite/sear-assembly-config@0.0.5

## 0.0.4

### Patch Changes

- Update the editor runtime and its dependencies for range summaries, incremental viewport rendering, cell text styles, and formula evaluation. Breaking changes include consolidated foundation utility exports and standardized runtime errors.
- Updated dependencies
  - @searsuite/sear-assembly-commands@0.0.4
  - @searsuite/sear-assembly-plugin@0.0.4
  - @searsuite/sear-domain-commands@0.0.4
  - @searsuite/sear-domain-doc@0.0.4
  - @searsuite/sear-domain-editor@0.0.4
  - @searsuite/sear-domain-transaction@0.0.4
  - @searsuite/sear-foundation-common@0.0.4

## 0.0.3

### Patch Changes

- Separate document and spreadsheet business kernels from presentation.

  Add the independent document kernel and Headless document entry, share business assembly between visual and Headless hosts, isolate editor-local node registrations, and make collaboration and toolbars optional. Embedded document presentation shares the pure layout service without creating a second business runtime.

  Breaking changes: document node registration is editor-local; visual documents require an event registrar; Core document snapshot load/export APIs are replaced by business commands and queries. Update dependent packages to consume the same contracts.

- Updated dependencies
  - @searsuite/sear-assembly-commands@0.0.3
  - @searsuite/sear-assembly-plugin@0.0.3
  - @searsuite/sear-domain-commands@0.0.3
  - @searsuite/sear-domain-doc@0.0.3
  - @searsuite/sear-domain-editor@0.0.3

## 0.0.2

### Patch Changes

- Release the independent Sheet and Workbook kernels with commands, queries, and observations. Separate business plugins from rendering and input views, update embedded document assembly, and fix editing, selection, formula navigation, and input regressions.

  Breaking API change: use the new Sheet state, Sheet kernel, Workbook kernel, and Sheet document assembly entry points. Presentation contributions use viewExtensions separately from business plugins. Header highlighting and zoom now belong to rendering views.

- Updated dependencies
  - @searsuite/sear-assembly-commands@0.0.2
  - @searsuite/sear-assembly-plugin@0.0.2
  - @searsuite/sear-domain-commands@0.0.2
  - @searsuite/sear-domain-doc@0.0.2
  - @searsuite/sear-domain-doc-schema@0.0.2
  - @searsuite/sear-domain-editor@0.0.2
  - @searsuite/sear-domain-ot@0.0.2
  - @searsuite/sear-domain-transaction@0.0.2
  - @searsuite/sear-foundation-di@0.0.2
  - @searsuite/sear-foundation-error@0.0.2
  - @searsuite/sear-foundation-platform@0.0.2
  - @searsuite/sear-foundation-subscription@0.0.2
