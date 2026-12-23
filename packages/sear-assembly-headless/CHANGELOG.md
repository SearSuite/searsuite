# @searsuite/sear-assembly-headless

## 0.0.9

### Patch Changes

- Integrate the new Board runtime and shared transaction architecture, support native document table row and column editing, resizing and reordering, and improve shared Sheet axis reordering and rendering.
- Refresh copyright notices and publish updated internal dependency versions.
- Updated dependencies
- Updated dependencies
  - @searsuite/sear-assembly-commands@0.0.9
  - @searsuite/sear-assembly-sheet-kernel@0.0.9
  - @searsuite/sear-assembly-doc-kernel@0.0.9
  - @searsuite/sear-assembly-workbook-kernel@0.0.9
  - @searsuite/sear-domain-formula-engine@0.0.9
  - @searsuite/sear-domain-formula-engine-ts@0.0.9
  - @searsuite/sear-foundation-di@0.0.3
  - @searsuite/sear-foundation-platform@0.0.9
  - @searsuite/sear-node-adapters@0.0.9
  - @searsuite/sear-plugin-collab@0.0.9
  - @searsuite/sear-assembly-board-kernel@0.0.2

## 0.0.8

### Patch Changes

- Update editor runtime dependencies for unified selections and table actions.
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @searsuite/sear-assembly-commands@0.0.8
  - @searsuite/sear-assembly-workbook-kernel@0.0.8
  - @searsuite/sear-domain-formula-engine@0.0.8
  - @searsuite/sear-domain-formula-engine-ts@0.0.8
  - @searsuite/sear-node-adapters@0.0.8
  - @searsuite/sear-plugin-collab@0.0.8
  - @searsuite/sear-assembly-doc-kernel@0.0.8
  - @searsuite/sear-assembly-sheet-kernel@0.0.8
  - @searsuite/sear-foundation-platform@0.0.8

## 0.0.7

### Patch Changes

- Update runtime and peer dependency versions to the current release contracts.
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @searsuite/sear-plugin-collab@0.0.7
  - @searsuite/sear-assembly-commands@0.0.7
  - @searsuite/sear-assembly-doc-kernel@0.0.7
  - @searsuite/sear-assembly-sheet-kernel@0.0.7
  - @searsuite/sear-assembly-workbook-kernel@0.0.7
  - @searsuite/sear-domain-formula-engine-ts@0.0.7
  - @searsuite/sear-domain-formula-engine@0.0.7
  - @searsuite/sear-foundation-platform@0.0.7
  - @searsuite/sear-node-adapters@0.0.7

## 0.0.6

### Patch Changes

- Update runtime dependencies for document editing and spreadsheet rendering.
- Updated dependencies
  - @searsuite/sear-assembly-commands@0.0.6
  - @searsuite/sear-assembly-sheet-kernel@0.0.6
  - @searsuite/sear-assembly-workbook-kernel@0.0.6
  - @searsuite/sear-domain-formula-engine@0.0.6
  - @searsuite/sear-domain-formula-engine-ts@0.0.6
  - @searsuite/sear-plugin-collab@0.0.6
  - @searsuite/sear-assembly-doc-kernel@0.0.6

## 0.0.5

### Patch Changes

- Fix confirmed spreadsheet formula and matrix edge cases, and improve recursive document node layout.
- Updated dependencies
  - @searsuite/sear-assembly-workbook-kernel@0.0.5
  - @searsuite/sear-domain-formula-engine-ts@0.0.5
  - @searsuite/sear-assembly-doc-kernel@0.0.5
  - @searsuite/sear-assembly-sheet-kernel@0.0.5
  - @searsuite/sear-domain-formula-engine@0.0.5
  - @searsuite/sear-assembly-commands@0.0.5
  - @searsuite/sear-plugin-collab@0.0.5

## 0.0.4

### Patch Changes

- Update internal runtime dependencies for compatibility with the 0.0.4 release.
- Updated dependencies
  - @searsuite/sear-assembly-commands@0.0.4
  - @searsuite/sear-assembly-doc-kernel@0.0.4
  - @searsuite/sear-assembly-sheet-kernel@0.0.4
  - @searsuite/sear-assembly-workbook-kernel@0.0.4
  - @searsuite/sear-domain-formula-engine@0.0.4
  - @searsuite/sear-domain-formula-engine-ts@0.0.4
  - @searsuite/sear-plugin-collab@0.0.4

## 0.0.3

### Patch Changes

- Separate document and spreadsheet business kernels from presentation.

  Add the independent document kernel and Headless document entry, share business assembly between visual and Headless hosts, isolate editor-local node registrations, and make collaboration and toolbars optional. Embedded document presentation shares the pure layout service without creating a second business runtime.

  Breaking changes: document node registration is editor-local; visual documents require an event registrar; Core document snapshot load/export APIs are replaced by business commands and queries. Update dependent packages to consume the same contracts.

- Updated dependencies
  - @searsuite/sear-assembly-commands@0.0.3
  - @searsuite/sear-assembly-doc-kernel@0.0.3
  - @searsuite/sear-assembly-sheet-kernel@0.0.3
  - @searsuite/sear-assembly-workbook-kernel@0.0.3
  - @searsuite/sear-domain-formula-engine@0.0.3
  - @searsuite/sear-domain-formula-engine-ts@0.0.3
  - @searsuite/sear-plugin-collab@0.0.3

## 0.0.2

### Patch Changes

- Release the independent Sheet and Workbook kernels with commands, queries, and observations. Separate business plugins from rendering and input views, update embedded document assembly, and fix editing, selection, formula navigation, and input regressions.

  Breaking API change: use the new Sheet state, Sheet kernel, Workbook kernel, and Sheet document assembly entry points. Presentation contributions use viewExtensions separately from business plugins. Header highlighting and zoom now belong to rendering views.

- Updated dependencies
  - @searsuite/sear-assembly-commands@0.0.2
  - @searsuite/sear-assembly-sheet-kernel@0.0.2
  - @searsuite/sear-assembly-workbook-kernel@0.0.2
  - @searsuite/sear-domain-formula-engine@0.0.2
  - @searsuite/sear-domain-formula-engine-ts@0.0.2
  - @searsuite/sear-foundation-di@0.0.2
  - @searsuite/sear-foundation-platform@0.0.2
  - @searsuite/sear-node-adapters@0.0.2
  - @searsuite/sear-plugin-collab@0.0.2
