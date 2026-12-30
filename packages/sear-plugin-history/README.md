# @searsuite/sear-plugin-history

`SheetHistoryPlugin` contributes Sheet commands, observations and session restoration. It injects the editor-local `HistoryPlugin` from `@searsuite/sear-assembly-plugin`. Sheet supplies transaction inverses, grouped edits, deletion metadata, external Workbook order and editing availability. The shared plugin retains the stacks and publishes status.

`DocHistoryPlugin` lives in `@searsuite/sear-assembly-doc` and uses the same infrastructure with RichDoc operations and document selections.

[API reference](https://searsuite.com/docs/ref/#sear-plugin-history)

## Repository

Repository: [searsuite/packages/sear-plugin-history](https://github.com/SearSuite/searsuite/tree/main/packages/sear-plugin-history).

Sheet history records the ordered transaction batch published by the owning kernel, inside the original command. The command commit context contains the command identity and optional history group. Undo and redo use the existing transaction algebra and do not consume executable plans from command lifecycle events.
