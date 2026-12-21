# @searsuite/sear-assembly-doc

Owns platform-neutral document features, semantic commands, queries, observations and editor-local state.

Embedded Sheet editing policies use `SheetEmbeddedEditorPlugin` and receive immutable document data only. They transform normalized input, inline styles or commits and observe semantic document changes. Their contract exposes neither Core nor presentation services; drawing and cell geometry are selected independently by the adapter.

`DocPlugin` owns business state and semantic contributions. Setup contexts contain no Core, renderer, native input or bound command dispatcher. Runtime contexts add commands after assembly. Committed document nodes are immutable plain data; editing materializes nodes through the editor-local schema registry.

Each Doc plugin declares `repaint` and `reflow` as booleans for its content mutations. Command registration attaches these declarations to the resulting transactions. Paint-only attribute updates reuse measured layout when possible; reflow and structural operations refresh the affected layout. Plugins whose commands affect only local interaction declare both flags false.

`DocEditingStatePlugin` owns `DocEditingState`: document content, selection, preferred navigation position and transient typing attributes. It applies transactions created by semantic feature plugins. The transaction maps the full `DocSelectionState` through its ordered operations and history stores that collection. `SelectionPlugin` registers set, add, remove, toggle, extend and clear intents. `TablePlugin` contributes rectangular cell, row, column and whole-table selection behavior through the editor-local registry. Both table presentations share these semantics. Formatting, clipboard capture, cut, paste and deletion resolve the contributed targets before committing one document transaction. `TextInputPlugin` contributes text insertion and deletion commands; clipboard, paragraph and style plugins create their own transactions against the same editing-state owner.

Logical IME composition and navigation commands work in Headless. Measured navigation snapshots are neutral data from the optional presentation. `DocEditModel` provides the Sheet-owned embedded edit draft and history without constructing a standalone Doc kernel or a layout engine. Embedded editing and range formatting consume the same editor-local inline style definitions. Each style mutation can declare a normalized toggle shortcut and a typography value predicate; the registered definitions drive shortcut dispatch and whole-cell typography validation.

MoveDocCursorCommand and DeleteDocContentCommand accept semantic editing intents. TextInputPlugin and DocNavigationPlugin own the behavior; native key mapping and viewport measurements stay in presentation adapters.

`DocClipboardPlugin` owns selection capture, format codecs and atomic cut/paste commands. Headless supports structured fragments and plain text. Hosts may register an HTML codec in the editor-local `DocClipboardCodecRegistry`; a cut command checks the captured selection after the host has accepted its clipboard data.

[API reference](https://searsuite.com/docs/ref/#sear-assembly-doc)

## Repository

Repository: [searsuite/packages/sear-assembly-doc](https://github.com/SearSuite/searsuite/tree/main/packages/sear-assembly-doc).

`SoftBreakPlugin` registers an inline break atom and `InsertDocSoftBreakCommand`. It retains one paragraph, preserves surrounding text styles, and participates in text flow, deletion, history and clipboard. Visual hosts select `DocSoftBreakView` independently. Collapsed inline-style commands stage typing attrs in the input owner; moving the caret clears that temporary override.

`DocTextDragPlugin` owns a transient, command-staged move session and publishes `ReadDocTextDragQuery` and `DocTextDragObservation`. It moves text within one registered text-block container using a single reversible OT plan. Drops inside the source, unsupported containers, Escape and stale editing sessions leave document content intact. Views own pointer thresholds and drop-caret painting.

`DocTableSheetAdapterPlugin` registers `ConvertDocTableToSheetCommand` and `ReplaceDocTableCellContentsCommand` for the optional Sheet table integration. `TablePlugin` registers `ResizeDocTableCommand` for both table presentations. The cell command commits replacement rich-text blocks for one or more source table cells as a single reversible Doc transaction. It validates the immutable source table reference and all source child indexes, and preserves each cell identity and attributes. The optional Sheet projection exposes logical-anchor to source-child addressing from the shared domain `resolveDocTableGrid` span traversal. It also copies the optional persisted CSR row heights and column widths into the projection for the Sheet assembly to initialize its dimension matrices. Each table mutation accepts the shared DocTableCommandSource input. The resize command validates the source and sparse axis shape, then commits a reversible attribute update for the selected row or column axis. Rendering and input hosts consume these commands and projections without owning document state.

`TablePlugin` provides `MergeDocTableCellsCommand`, `UnmergeDocTableCellsCommand` and `ClearDocTableCellsCommand`. They operate on one active logical table selection or a collapsed caret in one of its cells. Merge preserves nonempty source blocks in row-major order; unmerge restores the logical cells while keeping content in the anchor. Both renderers project the same reversible Doc transaction. During editor setup, feature plugins can contribute a typed no-argument command, label and availability predicate to `DocTableActionRegistry`. The registry is sealed when the editor starts. `ReadDocTableActionsQuery` exposes serializable action descriptors and a normalized selection.
