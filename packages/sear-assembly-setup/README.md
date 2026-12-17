# @searsuite/sear-assembly-setup

Composes editor runtimes with commands, queries, and host adapters.

## Start from npm

Use the matching package releases with the complete [Sheet](https://searsuite.com/docs/quickstart/#single-sheet) or [Workbook](https://searsuite.com/docs/quickstart/#install) Quickstart. The [standalone npm project](https://github.com/SearSuite/searsuite-browser/tree/main/examples/npm) contains the same code.

`createSheetEditor` requires platform adapters; installing this package alone does not create a browser view. The examples define an application-owned `createBrowserAdapters(canvas)` helper. That helper is not an export of this package. Rich-text cell presentation defaults to the real embedded Doc view from `@searsuite/sear-assembly-sheet-doc`; hosts can explicitly replace `embeddedEditor`. A toolbar and collaboration transport are optional.

Initialize document state before creating the editor. After creation, mutate through `editor.commands`, read through `editor.queries`, subscribe through `editor.observations`, and call `editor.destroy()` when unmounting. Runtime state snapshots are not durable JSON; Sheet persistence uses `serializeSheetDocumentState` and `deserializeSheetDocumentState` from `@searsuite/sear-assembly-sheet-state`.

`plugins` installs state and business behavior; `viewExtensions` installs independent `SheetView` implementations for drawing and input. Doc composition uses the corresponding `DocView` contract. Sheet and Doc visual factories attach to the same business assembly used by their Headless factories. Visual Doc hosts explicitly supply an event registrar; no empty native adapter is installed automatically. Business plugins declare neutral commands, queries, observations and state contributions; they do not receive Core or render objects.

Standalone Doc returns the same `DocEditor` business facade as Headless. Focus and explicit redraw use `FocusDocCommand` and `RenderDocCommand`; layout diagnostics use `ReadDocVirtualLayoutQuery` and `DocVirtualLayoutObservation`. Those presentation-only definitions are installed by visual composition. `DocViewRuntime` provides commands, queries, observations and visual services, without exposing the business input owner or plugin manager. Views can contribute their own commands, queries, observations, capabilities and local session restoration.

Add `DocZoomView` to `viewExtensions` to enable local display zoom. Hosts use `SetDocZoomCommand`, `ReadDocZoomQuery` and `DocZoomObservation`; native zoom actions use the same command. The default range is 50–200% with 10% increments. Zoom retains the host-resolved text wrapping width, scales pointer and native input coordinates through the shared `CoordinateTransformer`, and updates the logical visible range and scroll limits. Host viewport resize still recomputes the wrapping width. `DocZoomSessionStateDefinition` restores display scale before viewport position; zoom does not enter document exports, history or collaboration. Controls belong to the host, and the extension is optional.

[API reference](https://searsuite.com/docs/ref/#sear-assembly-setup)

## Repository

Repository: [searsuite/packages/sear-assembly-setup](https://github.com/SearSuite/searsuite/tree/main/packages/sear-assembly-setup).

Doc views derive caret geometry from measured font metrics and preserve wrapped-line affinity. Changed editing positions are revealed through the viewport owner; wheel and scroll-only frames retain their chosen viewport. `DocSoftBreakView` maps the optional text line-break input intent to its semantic command.

`DocTextDragView` consumes the optional text-drag plugin through commands and observations. Shared text layout resolves Unicode bidirectional runs before painting and exposes matching visual caret/selection geometry; logical document offsets remain UTF-16 source offsets. Web shaping and drawing implement native directional runs.

`DocBlockLayoutRegistry` selects an editor-local layout strategy for each node type and recursively dispatches child nodes. Built-in paragraph and text strategies share `DocTextLayoutMeasurer`; it shapes inline leaves and wraps their combined text without knowing which container owns the paragraph. `DocVirtualLayoutStore` requests one block layout only on cache misses and retains the resulting geometry. `DocTableView` registers the default native table view. It wraps cell content in equal-width columns, sizes rows to their content, and addresses merged cells through the top-left anchors in the original Doc tree.

A node-type layout contribution can provide `createBlock` to render its complete measured root block. A Doc view declares `requiresDocumentLayout` for content invalidation and `retainsDocumentBlocks` when its scene supports layout-diff reconciliation. Viewport changes invalidate the layout projection independently of the content view implementation.

Add `DocSheetTableView` to `createDocEditor({ adapters, documentState, viewExtensions: [DocSheetTableView] })` to choose Sheet rendering for top-level table blocks. The extension binds `DocTableBlockRenderer` in the editor's DI container. It projects each complete table to Sheet cell and merge matrices and passes them to `createDocEmbeddedSearCoreEditor`. The embedded scene uses the standalone Sheet grid, headers, and merged-cell renderer. Doc uses the scene's reported width and height, including headers, to place the block and determine the horizontal scroll extent. The embedded Sheet uses `SheetSelectionPlugin` for pointer selection of cells, ranges, rows, and columns. Selection stays local to the embedded Sheet. The embedded Sheet assembles the same `SheetCellEditorPlugin`, `SheetCellEditorView`, and injected lightweight Sheet cell document editor as a standalone Sheet. Its local Sheet kernel owns cell, merge, dimension, selection and edit state. The parent Doc forwards input intents through Sheet commands and hosts the editor view’s overlay. The intrinsic table dimensions come from the Sheet geometry. Double-click, F2 or printable input enters a cell edit session. Enter or clicking another cell commits a Sheet data transaction using the host’s rich-text commit strategy, and Escape cancels the draft. These edits belong to the projection of the current committed table snapshot and are not persisted in the Doc document.
