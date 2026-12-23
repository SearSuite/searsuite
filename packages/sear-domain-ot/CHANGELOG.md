# @searsuite/sear-domain-ot

## 0.0.9

### Patch Changes

- Integrate the new Board runtime and shared transaction architecture, support native document table row and column editing, resizing and reordering, and improve shared Sheet axis reordering and rendering.
- Refresh copyright notices and publish updated internal dependency versions.
- Updated dependencies
- Updated dependencies
  - @searsuite/sear-foundation-rect@0.0.4
  - @searsuite/sear-domain-doc-schema@0.0.8
  - @searsuite/sear-foundation-error@0.0.3
  - @searsuite/sear-domain-board@0.0.2

## 0.0.8

### Patch Changes

- Update editor runtime dependencies for unified selections and table actions.
- Updated dependencies
  - @searsuite/sear-foundation-rect@0.0.3

## 0.0.7

### Patch Changes

- Update runtime and peer dependency versions to the current release contracts.
- Updated dependencies
  - @searsuite/sear-domain-doc-schema@0.0.7

## 0.0.3

### Patch Changes

- Batch cell updates and multiline edits, improve fill handle dragging and avoid stale canvas content after resizing.

## 0.0.2

### Patch Changes

- Release the independent Sheet and Workbook kernels with commands, queries, and observations. Separate business plugins from rendering and input views, update embedded document assembly, and fix editing, selection, formula navigation, and input regressions.

  Breaking API change: use the new Sheet state, Sheet kernel, Workbook kernel, and Sheet document assembly entry points. Presentation contributions use viewExtensions separately from business plugins. Header highlighting and zoom now belong to rendering views.

- Updated dependencies
  - @searsuite/sear-domain-doc-schema@0.0.2
  - @searsuite/sear-foundation-error@0.0.2
  - @searsuite/sear-foundation-rect@0.0.2
