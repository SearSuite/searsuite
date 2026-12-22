# sear-assembly-board

`BoardNodesPlugin` owns the placement collection. Its contributions register typed add, remove and geometry update commands, document and node queries, a resource query, and document observations. `BoardNodesPlugin` declares the versioned `BoardTransactionOT` contribution. Add, remove and geometry-update commands use semantic Board OT factories and `createTransaction()`. `ApplyBoardOperationsCommand` applies an already rebased remote batch atomically. `BoardChangesObservation` emits detached operations and their transaction origin after successful publication. Resource content remains independently owned. Resource IDs are supplied by resource owners; the injected resource reader resolves their serialized snapshots.

`DocBoardPlugin` contributes the optional `DocBoardNode` schema to a Doc kernel. Its attributes describe the Board resource and frame size.

Extend `BoardPlugin<State>` for optional Board business features. The shared lifecycle registers commands, queries, observations, session adapters and typed capabilities. Reducers use staged owner state, and committed values are prepared through the plugin-owned state contract. `CaptureBoardSessionStateCommand` captures local plugin sessions independently of placement snapshots.
