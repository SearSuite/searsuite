# @searsuite/sear-plugin-collab

Connects committed editor transactions to host collaboration transports.

`SheetCollaborationPlugin` registers transport commands and connection status when the host supplies a transport or a borrowed channel. It injects `CollaborationPlugin` from `@searsuite/sear-assembly-plugin` to resolve versioned OT owners, deliver remote operations through the Sheet command bus and submit committed local edits. Disposing the adapter detaches the mounted editor. Only an editor-owned channel is destroyed.

Doc, Board and BaseBook can use a host-owned channel through the same `EditorCollaborationChannel` contract. Their typed receive commands accept only one-use delivery numbers. An unmounted channel can keep its own transport and revision state.

[API reference](https://searsuite.com/docs/ref/#sear-plugin-collab)

## Repository

Repository: [searsuite/packages/sear-plugin-collab](https://github.com/SearSuite/searsuite/tree/main/packages/sear-plugin-collab).
