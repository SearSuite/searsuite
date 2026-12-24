# @searsuite/sear-plugin-clipboard

Provides Sheet copy, paste, traversal, and clipboard serialization. The shared clipboard MIME functions support native text-input and asynchronous platform transports. `SheetPasteMode.Content` transfers stored cell contents while retaining existing metadata and merge geometry. It permits a local cut move only when the range-move plan affects the cell data owner. `SheetPasteMode.ContentAndOwnerFormats` also applies the destination’s registered format transfers, without copying merge geometry, generic styles or owner data. A host can bind `SheetClipboardPasteModeSymbol` to limit paste commands to its supported mode.

[API reference](https://searsuite.com/docs/ref/#sear-plugin-clipboard)

## Repository

Repository: [searsuite/packages/sear-plugin-clipboard](https://github.com/SearSuite/searsuite/tree/main/packages/sear-plugin-clipboard).

A pending cut owns a detached, immutable source range independently of the public cut command response. Workbook cut preparation enters its own command and asks the active source Sheet to plan and preview the clear with the same clipboard rules. Only the validated prospective source snapshot is retained by the workbook.
