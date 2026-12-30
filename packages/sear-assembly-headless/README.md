# @searsuite/sear-assembly-headless

Creates Sheet, Workbook and Doc editors for tests, servers, and other runtimes without a visual host.

## Start from npm

Use Node.js 22 or later and matching package releases. Install the Headless runtime and the APIs used by this example:

```sh
npm install @searsuite/sear-assembly-headless @searsuite/sear-assembly-sheet-state @searsuite/sear-plugin-formula
```

Create `headless.mjs`, then run `node headless.mjs`:

```js
import { createHeadlessEditor } from '@searsuite/sear-assembly-headless';
import { createEmptySheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import { GetFormulaCellStatusCommand, waitForFormulaIdle } from '@searsuite/sear-plugin-formula';

const sheetState = createEmptySheetDocumentState(4, 4);
sheetState.sheetData.addItem(0, 0, { type: 'number', value: 21 });
sheetState.sheetData.addItem(1, 0, { type: 'formula', formula: '=A1*2' });

const editor = createHeadlessEditor({ sheetState });
try {
  await waitForFormulaIdle(editor.commands);
  console.log(editor.commands.run(GetFormulaCellStatusCommand, { row: 1, col: 0 }).status.result); // 42
} finally {
  editor.destroy();
}
```

Headless composition omits the Sheet view subscriber: it does not automatically generate scene nodes or paint after commits. State, formula, command, query, observation, history, and persistence behavior remain available. `SheetCommitObservation` from `@searsuite/sear-assembly-sheet-kernel` exposes the current publication revision and changed state-owner identities. Subscriptions receive an initial snapshot; empty read-only pipelines do not generate further commit notifications.

Business plugins run without Core, rendering types or view hooks. Headless composes the independent Sheet and Workbook business runtimes directly. Its dependency graph contains no scene, renderer, native input adapters or visual assembly. Visual hosts attach presentation through their own assembly.

No browser, Canvas or Vite is needed. The `.mjs` extension enables ESM imports and top-level `await`. Formula evaluation is scheduled, so wait for idle before reading a computed result.

## Workbook and persistence

`createHeadlessWorkbookEditor` accepts `documentState` created with `createWorkbookDocumentState` from `@searsuite/sear-domain-workbook`. Install the Workbook packages when using that API. Add `plugins: [WorkbookFormulaPlugin]` from `@searsuite/sear-assembly-workbook-kernel` for cross-Sheet formulas. History is already installed by default; do not register `WorkbookHistoryPlugin` again. The Workbook owns its mounted Sheet editors and must be destroyed as a unit.

For durable Sheet JSON, obtain the runtime state through `ExportSheetStateCommand` from `@searsuite/sear-assembly-sheet-kernel` and pass its `sheetState` to `serializeSheetDocumentState` before JSON encoding. Restore using `deserializeSheetDocumentState`. Workbook persistence uses `serializeWorkbookDocumentState` / `deserializeWorkbookDocumentState`. These serializers encode document data, not active selections, UI sessions or arbitrary plugin caches; extra document owners must contribute codecs.

See the [complete Headless example](https://searsuite.com/docs/quickstart/#headless) and the [standalone npm project](https://github.com/SearSuite/searsuite-browser/tree/main/examples/npm) for calculation, serialization and round-trip checks against matching package releases. Network-backed formula services and storage are host responsibilities.

[API reference](https://searsuite.com/docs/ref/#sear-assembly-headless)

## Document runtime

`createHeadlessDocEditor({ documentState: { document: [] } })` creates a document business runtime with default semantic plugins, editing, selection, undo/redo, queries, committed observations and session restoration. Its facade exposes commands, queries, observations, services and destroy(). It requires no renderer, layout engine, text shaper, native input or toolbar. Logical composition, selection and history belong to the business runtime. See [Doc kernel](../sear-assembly-doc-kernel/README.md) for a complete example.

## Collaboration and undo

Doc, BaseBook and Board accept an optional `collaboration` channel implementing `EditorCollaborationChannel`. The host owns the channel and can reattach it after `destroy()`. Sheet and Workbook opt in through transport configuration. Without a channel or transport the editor retains local history and skips collaboration setup.

History belongs to one editor. A committed remote change rebases retained operations without creating a local undo step. Undo and redo publish their own committed operations to peers. Session capture records local stacks separately from the document snapshot.

## Board

`createHeadlessBoardEditor({ documentState, resourceReader, plugins, sessionState, collaboration })` creates the Board business kernel directly. Use the commands and queries exported by `sear-assembly-board` to manage placements, extract a detached document snapshot and resolve resource snapshots through the supplied reader. No scene, camera, render context or native input adapter is allocated.

## BaseBook

`createHeadlessBaseBookEditor({ documentState, plugins, sessionState, collaboration })` creates one BaseBook for all tables and views using Node adapters. A visual host can use `createBaseBook` from `@searsuite/sear-assembly-base-kernel` with its own platform adapter and [attach a presentation](../sear-assembly-setup/README.md#basebook-presentation). Navigation belongs to the local book session. Selecting a view or collapsing a table leaves document snapshots and collaborative operations unchanged.

`UndoBaseCommand` and `RedoBaseCommand` from `@searsuite/sear-assembly-base` return a Boolean `result` indicating whether a history entry was applied. `ReadBaseHistoryStatusQuery` and `BaseHistoryStatusObservation` expose `canUndo` and `canRedo`. Board uses the corresponding `UndoBoardCommand`, `RedoBoardCommand`, `ReadBoardHistoryStatusQuery` and `BoardHistoryStatusObservation` from `@searsuite/sear-assembly-board`.
