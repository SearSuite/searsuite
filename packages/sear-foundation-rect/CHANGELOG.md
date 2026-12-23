# @searsuite/sear-foundation-rect

## 0.0.4

### Patch Changes

- Integrate the new Board runtime and shared transaction architecture, support native document table row and column editing, resizing and reordering, and improve shared Sheet axis reordering and rendering.
- Refresh copyright notices and publish updated internal dependency versions.
- Updated dependencies
  - @searsuite/sear-foundation-error@0.0.3

## 0.0.3

### Patch Changes

- Reuse table geometry and selection rendering, reflow documents on zoom, scope input and preserve grid lines within block selections. Breaking: use the updated editor capabilities and cell projection commands.

## 0.0.2

### Patch Changes

- Release the independent Sheet and Workbook kernels with commands, queries, and observations. Separate business plugins from rendering and input views, update embedded document assembly, and fix editing, selection, formula navigation, and input regressions.

  Breaking API change: use the new Sheet state, Sheet kernel, Workbook kernel, and Sheet document assembly entry points. Presentation contributions use viewExtensions separately from business plugins. Header highlighting and zoom now belong to rendering views.

- Updated dependencies
  - @searsuite/sear-foundation-error@0.0.2
