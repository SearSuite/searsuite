# @searsuite/sear-assembly-doc-kernel

Composes document state, transactions, commands, queries, observations, history and plugin lifecycle without Core, rendering or native input adapters.

`createDocKernelEditor` creates an independent document business runtime. Hosts supply a `Platform` implementation and initial `documentState`. `createHeadlessDocEditor` in `@searsuite/sear-assembly-headless` selects Node host services.

```ts
import { createHeadlessDocEditor } from '@searsuite/sear-assembly-headless';
import { InsertDocTextCommand } from '@searsuite/sear-assembly-doc';
import { DocCommitObservation, ReadDocTextQuery } from '@searsuite/sear-assembly-doc-kernel';

const editor = createHeadlessDocEditor({ documentState: { document: [] } });
const unsubscribe = editor.observations.subscribe(DocCommitObservation, commit => {
  console.log(commit.revision, commit.changedOwners);
});
editor.commands.run(InsertDocTextCommand, { text: 'Hello' });
console.log(editor.queries.run(ReadDocTextQuery, undefined));
unsubscribe();
editor.destroy();
```

Commands are the mutation entry point. Queries return detached values, bounded readers or validated immutable data; observations deliver committed state without mutation authority. A failed observer cannot roll back a successful commit. Plugins own business state and semantic contributions. Each editor owns its node definitions and registries.

`prepareDocKernel` is the composition entry point shared by business-only and visual hosts. `SearCoreDoc` consumes `DocKernel` publications through the assembly-owned port and owns layout, scene updates and native input presentation. It does not hold a second document snapshot or execute a separate state transaction implementation. Views request edits through the same command bus. Destroying a visual subscriber is separate from destroying the business runtime.


The returned `DocEditor` contract is owned by `@searsuite/sear-assembly-commands`: `commands`, `queries`, `observations`, `services` and `destroy()`. Read text/content through `ReadDocTextQuery` and `ReadDocDocumentQuery`; replace content through `LoadDocumentCommand`. `ReadDocCommittedStateQuery` returns deeply frozen plain document data for incremental consumers without copying the tree on every read.

Business plugin setup receives neutral configuration, data, queries and observations. Bound commands are available in initialize/start runtime contexts. Logical composition is owned by `DocCompositionPlugin`, with commands, a query and an observation available without native input. Navigation consumes neutral `LayoutSnapshot` data supplied through `UpdateDocNavigationSnapshotCommand`; no layout engine is allocated by this runtime.

Public commit observers receive their own projected data outside command authority. The assembly-owned port closes to new consumers when the editor becomes live.

## History and synchronization

The default `DocHistoryPlugin` adapts document operations and selections to `HistoryPlugin`. Undo and redo run through document commands and become visible only after a successful commit. They use the same RichDoc transaction owner as local editing.

Supply `collaboration` with an `EditorCollaborationChannel` to mount `DocCollaborationPlugin` in either host. The shared `CollaborationPlugin` registers `doc.input` and any opted-in extension owners. It decodes incoming operations and dispatches them through the document command pipeline. A remote edit updates the selection and rebases local history without echoing the edit. Destruction releases the remote applier while retaining the host channel.
