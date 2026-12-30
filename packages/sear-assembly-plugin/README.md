# @searsuite/sear-assembly-plugin

Defines plugin lifecycle, state contributions, services, and extension registries.

`Plugin` extends the presentation-independent `StatePlugin` ownership contract from `@searsuite/sear-domain-state`. Plugins own state reduction, transaction algebra, document codecs and neutral data projections. Sheet, Doc, Board, Base and Workbook feature contracts add commands, queries, observations and session registration without exposing Core, render nodes or native input types.

Presentation uses separate `SheetView`, `DocView`, `BoardView` and `BaseView` extensions from `@searsuite/sear-assembly-setup`. These extensions own painting, layout and input and are selected independently at composition time. A business plugin initializes and executes commands without a mounted view.

## Business plugins

Sheet, Doc, Board and Base derive their feature contracts from `BusinessPlugin`. Business features and views use `PluginImplementation` and `registerPluginServices`. The assembly validates unique tokens and installs all bindings before it calls `registerServices`, then resolves each owner in the editor's own container. Use `configure` to provide configuration. After configuration, `registerPluginContributions` runs each registration phase across the group in order. It installs commands, queries, observations, session adapters and capabilities. Read capabilities published by peers in `initialize` or later. `businessPluginLifecycle` starts each plugin once and releases owners in reverse order. The assembly continues teardown if a plugin fails to release its resources.

`BusinessServicePlugin` gives each state-independent plugin an editor-local key and a single binding. Initializing the binding returns an idempotent disposer held by the domain adapter. The adapter releases its binding when the editor closes. This keeps disposal authority out of the read-only DI interface.

`HistoryPlugin` grants one domain adapter access to its bounded undo and redo stacks. The adapter describes the inverse edit, handles domain-specific grouping and calls `complete` only after an atomic commit. Subscribers receive detached availability snapshots without command authority.

`CollaborationPlugin` binds a host channel to the editor's OT owners. The composition root injects the kernel's ordered publication stream through `registerCollaborationCommitSource`. The plugin forwards accepted local edits and history replays in revision order, including when an observer issues a nested command. It verifies and decodes remote deliveries and excludes them from outgoing synchronization. Host callbacks run outside command authority. An editor-owned channel changes its own state under the command boundary and releases that authority before calling the transport. Both plugins run in Headless without presentation services.

Sheet and Doc listeners receive separate copies of committed transactions. An entry and its position in the listener's batch refer to the same copy. `TRANSACTION_LINEAGE_META_KEY` identifies a local edit across copies and history replays within the session. This lets a workbook recover references after structural undo without relying on listener order.

[API reference](https://searsuite.com/docs/ref/#sear-assembly-plugin)

## Presentation lifecycle

A `PresentationPlugin` belongs to one mounted surface. Declare a static DI symbol and inject services in the constructor. Register feature behavior in `onInitialize` and return a disposer. The presentation releases dependent plugins before their providers, including when a later installation fails.

`PresentationContributions` keeps a stable read-only snapshot. Higher priorities win, followed by the most recent registration at equal priority. A new entry with the same key temporarily shadows the previous owner. Releasing that entry restores any live predecessor. The editor seals registration after setup and applies its write boundary to both registration and removal.

## Repository

Repository: [searsuite/packages/sear-assembly-plugin](https://github.com/SearSuite/searsuite/tree/main/packages/sear-assembly-plugin).
