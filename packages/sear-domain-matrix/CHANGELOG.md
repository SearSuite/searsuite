# @searsuite/sear-domain-matrix

## 0.0.9

### Patch Changes

- Integrate the new Board runtime and shared transaction architecture, support native document table row and column editing, resizing and reordering, and improve shared Sheet axis reordering and rendering.
- Refresh copyright notices and publish updated internal dependency versions.
- Updated dependencies
- Updated dependencies
  - @searsuite/sear-domain-ot@0.0.9
  - @searsuite/sear-foundation-rect@0.0.4
  - @searsuite/sear-domain-state@0.0.8
  - @searsuite/sear-foundation-common@0.0.8
  - @searsuite/sear-foundation-error@0.0.3
  - @searsuite/sear-foundation-utils@0.0.6

## 0.0.8

### Patch Changes

- Update editor runtime dependencies for unified selections and table actions.
- Updated dependencies
  - @searsuite/sear-domain-ot@0.0.8

## 0.0.7

### Patch Changes

- - feat(editor)!: support embedded Sheet resizing and unify plugin extension contracts
  - feat(editor)!: support sparse table dimensions and consolidate shared editor infrastructure
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @searsuite/sear-domain-ot@0.0.7
  - @searsuite/sear-domain-state@0.0.7
  - @searsuite/sear-foundation-common@0.0.7

## 0.0.6

### Patch Changes

- Batch cell updates and multiline edits, improve fill handle dragging and avoid stale canvas content after resizing.
- Updated dependencies
  - @searsuite/sear-foundation-common@0.0.5
  - @searsuite/sear-domain-state@0.0.5
  - @searsuite/sear-domain-ot@0.0.3

## 0.0.5

### Patch Changes

- Fix confirmed spreadsheet formula and matrix edge cases, and improve recursive document node layout.
- Updated dependencies
  - @searsuite/sear-foundation-utils@0.0.5

## 0.0.4

### Patch Changes

- Update the editor runtime and its dependencies for range summaries, incremental viewport rendering, cell text styles, and formula evaluation. Breaking changes include consolidated foundation utility exports and standardized runtime errors.
- Updated dependencies
  - @searsuite/sear-domain-state@0.0.4
  - @searsuite/sear-foundation-common@0.0.4
  - @searsuite/sear-foundation-utils@0.0.4

## 0.0.2

### Patch Changes

- Release the independent Sheet and Workbook kernels with commands, queries, and observations. Separate business plugins from rendering and input views, update embedded document assembly, and fix editing, selection, formula navigation, and input regressions.

  Breaking API change: use the new Sheet state, Sheet kernel, Workbook kernel, and Sheet document assembly entry points. Presentation contributions use viewExtensions separately from business plugins. Header highlighting and zoom now belong to rendering views.

- Updated dependencies
  - @searsuite/sear-domain-ot@0.0.2
  - @searsuite/sear-domain-state@0.0.2
  - @searsuite/sear-foundation-common@0.0.2
  - @searsuite/sear-foundation-error@0.0.2
