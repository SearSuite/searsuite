# sear-assembly-sheet-state

Composes Sheet document snapshots and codecs without presentation services.

Runtime initialization uses `cloneSheetDocumentStateForCommit` before locking a new state. Public snapshots use `cloneSheetDocumentState` to provide independent mutable copies.
