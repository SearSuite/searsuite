# @searsuite/sear-domain-format

## 0.0.8

### Patch Changes

- Refresh copyright notices and publish updated internal dependency versions.
- Updated dependencies
  - @searsuite/sear-foundation-utils@0.0.6

## 0.0.7

### Patch Changes

- - fix(sheet): correct formula evaluation, workbook references, and cell editing

## 0.0.5

### Patch Changes

- Updated dependencies
  - @searsuite/sear-foundation-utils@0.0.5

## 0.0.4

### Patch Changes

- Update the editor runtime and its dependencies for range summaries, incremental viewport rendering, cell text styles, and formula evaluation. Breaking changes include consolidated foundation utility exports and standardized runtime errors.
- Updated dependencies
  - @searsuite/sear-foundation-utils@0.0.4

## 0.0.2

### Patch Changes

- Release the independent Sheet and Workbook kernels with commands, queries, and observations. Separate business plugins from rendering and input views, update embedded document assembly, and fix editing, selection, formula navigation, and input regressions.

  Breaking API change: use the new Sheet state, Sheet kernel, Workbook kernel, and Sheet document assembly entry points. Presentation contributions use viewExtensions separately from business plugins. Header highlighting and zoom now belong to rendering views.
