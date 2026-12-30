# sear-assembly-workbook-kernel

Owns workbook feature contracts, commands, transactions, formulas and sessions without rendering.

`workbook.commands.run(definition, input)` returns `{ success: true, result }`. For an asynchronous handler, await the returned promise before reading its result. Exceptions and rejected promises propagate to the caller.

Use `WorkbookSheetListObservation` for tab navigation. Its detached snapshot contains the ordered sheet IDs, names, visibility and colors.

Workbook formula evaluation uses an editor-local `CellFormulaValueConverterRegistry` for persisted values. Workbook plugins may register converters during composition; each mounted Sheet receives its own registry with the workbook's contributed definitions. An observation definition may supply a value-detachment policy when its snapshot contains retained read-only references.

## Observe workbook changes

Subscribe once to receive future document commits across sheet switches. Each atomic commit that touches persisted state produces one event. Editing drafts, changing the selection and switching the active tab are session actions. Confirming an edit publishes the committed value.

```ts
import { WorkbookChangesObservation } from '@searsuite/sear-assembly-workbook-kernel';

const unsubscribe = workbook.observations.subscribe(WorkbookChangesObservation, (event) => {
  if (event.scope === 'sheet') {
    console.log(event.sequence, event.sheetId, event.changes);
  } else {
    console.log(event.sequence, event.transactionId, event.beforeSheets, event.afterSheets);
  }
});

// When the consumer is disposed
unsubscribe();
```

Sheet changes identify the affected document modules. Direct operations carry the owning plugin's encoded batches and codec version. A change with `detail: null` identifies modules to read again, including modules that reacted to another owner's transaction.

Workbook transactions carry ordered tab descriptors before and after the commit. `changedSheetIds` identifies added, removed or replaced sheet payloads. `metadataChanged` signals a change to workbook metadata. `sequence` orders observed events within one live workbook instance. To initialize from existing content, use `ExportWorkbookStateCommand`.


`HandleWorkbookTabDragCommand` captures a tab source, validates the latest relative destination and clears the gesture on release or cancellation. `MoveWorkbookSheetRelativeCommand` resolves the current order and delegates to `MoveWorkbookSheetCommand`, which owns the persisted reorder.

Cross-Sheet cut and paste is prepared through the mounted source and target Sheets. The target builds its preview with the normal clipboard codec and validation. The Workbook keeps the prepared states private and commits a move once while the target revision is current. The shared history order advances under the owning Workbook or mounted Sheet command.

`WorkbookHistoryPlugin` injects its own `HistoryPlugin`. It keeps structural transactions and declared multi-Sheet content edits separate from each mounted Sheet's undo stack. The Workbook sequence determines which edit the active Sheet should replay next.
