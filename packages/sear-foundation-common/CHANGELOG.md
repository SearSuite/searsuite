# @searsuite/sear-foundation-common

## 0.0.8

### Patch Changes

- Refresh copyright notices and publish updated internal dependency versions.

## 0.0.7

### Patch Changes

- - feat(editor)!: support sparse table dimensions and consolidate shared editor infrastructure

## 0.0.5

### Patch Changes

- Support persistent document indexing, immutable snapshots and efficient transactional updates.

## 0.0.4

### Patch Changes

- Update the editor runtime and its dependencies for range summaries, incremental viewport rendering, cell text styles, and formula evaluation. Breaking changes include consolidated foundation utility exports and standardized runtime errors.

## 0.0.2

### Patch Changes

- Release the independent Sheet and Workbook kernels with commands, queries, and observations. Separate business plugins from rendering and input views, update embedded document assembly, and fix editing, selection, formula navigation, and input regressions.

  Breaking API change: use the new Sheet state, Sheet kernel, Workbook kernel, and Sheet document assembly entry points. Presentation contributions use viewExtensions separately from business plugins. Header highlighting and zoom now belong to rendering views.
