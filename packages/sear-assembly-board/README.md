# sear-assembly-board

`BoardNodesPlugin` owns the placement collection. Its contributions register typed add, remove and geometry update commands, document and node queries, a resource query, and document observations. Commands stage owner operations in the shared state kernel. Resource IDs are supplied by resource owners; the injected resource reader resolves their serialized snapshots.

`DocBoardPlugin` contributes the optional `DocBoardNode` schema to a Doc kernel. Its attributes describe the Board resource and frame size.
