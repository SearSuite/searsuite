# @searsuite/sear-foundation-platform

## 0.0.9

### Patch Changes

- Refresh copyright notices and publish updated internal dependency versions.
- Updated dependencies
  - @searsuite/sear-foundation-di@0.0.3
  - @searsuite/sear-foundation-error@0.0.3

## 0.0.8

### Patch Changes

- Reuse table geometry and selection rendering, reflow documents on zoom, scope input and preserve grid lines within block selections. Breaking: use the updated editor capabilities and cell projection commands.

## 0.0.7

### Patch Changes

- - feat(editor)!: support sparse table dimensions and consolidate shared editor infrastructure
  - feat(sheet)!: share view extension composition across standalone and embedded sheets

## 0.0.2

### Patch Changes

- Release the independent Sheet and Workbook kernels with commands, queries, and observations. Separate business plugins from rendering and input views, update embedded document assembly, and fix editing, selection, formula navigation, and input regressions.

  Breaking API change: use the new Sheet state, Sheet kernel, Workbook kernel, and Sheet document assembly entry points. Presentation contributions use viewExtensions separately from business plugins. Header highlighting and zoom now belong to rendering views.

- Updated dependencies
  - @searsuite/sear-foundation-di@0.0.2
  - @searsuite/sear-foundation-error@0.0.2
