# sear-assembly-board-kernel

`createBoardKernelEditor` composes Board business services in an editor-local container. The visual and Headless entries share `prepareBoardKernel`, the typed command dispatcher, `StateKernel` publication authority, queries, observations and lifecycle. `PluginManager` registers the Board owner’s OT family and relation. Local commands and rebased remote operation batches share the same transaction path and state-write boundary. The optional `resourceReader` accepts resource references and returns serializable data. No rendering packages are part of the business dependency graph.

Both Board hosts select additional `BoardPlugin` implementations through `plugins`. The DI container constructs one instance per editor, and the kernel stages owner transactions as an atomic batch through the shared `StateKernel`. Configurations, typed commands, queries, observations, capabilities, session restoration and lifecycle hooks are installed before the runtime is sealed.
