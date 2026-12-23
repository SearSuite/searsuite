# @searsuite/sear-domain-doc-schema

## 0.0.8

### Patch Changes

- Refresh copyright notices and publish updated internal dependency versions.
- Updated dependencies
  - @searsuite/sear-foundation-common@0.0.8

## 0.0.7

### Patch Changes

- - feat(editor): render sparse table dimensions and fix selection outline clipping
  - feat(editor)!: support sparse table dimensions and consolidate shared editor infrastructure
  - feat(doc): add command to convert tables to Sheet matrices
  - feat(doc): define table view protocol and merged cell schema
- Updated dependencies
  - @searsuite/sear-foundation-common@0.0.7

## 0.0.2

### Patch Changes

- Release the independent Sheet and Workbook kernels with commands, queries, and observations. Separate business plugins from rendering and input views, update embedded document assembly, and fix editing, selection, formula navigation, and input regressions.

  Breaking API change: use the new Sheet state, Sheet kernel, Workbook kernel, and Sheet document assembly entry points. Presentation contributions use viewExtensions separately from business plugins. Header highlighting and zoom now belong to rendering views.
