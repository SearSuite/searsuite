# @searsuite/sear-assembly-editor-kernel

Shared business composition for Base and Board. `prepareBusinessKernel` installs the document owner and feature plugins in an editor-local container. The assembly configures every owner before it registers commands, queries, observations, session adapters and capabilities in that order. Initialization can then use the complete set of contributions. Hosts expose the typed facade and retain control of teardown.

`PluginStateKernel` stages operations in `StateKernel`, validates the full batch and publishes only on success. Each commit records accepted transactions in application order and groups the changes by affected owner. The scoped history adapter uses `HistoryPlugin` from `@searsuite/sear-assembly-plugin` to retain invertible operations. Replay consumes an entry only when the matching batch commits and retains only effective changes for the opposite direction. Sessions store stable OT owner identifiers and encoded operations.

Supply `collaboration` to opt into `CollaborationPlugin`. Each mounted channel delivery runs once through a typed editor command. Remote changes rebase the retained inverse operations, and only local edits and history replay are sent to the host. The host controls the lifetime of its resource channel.
