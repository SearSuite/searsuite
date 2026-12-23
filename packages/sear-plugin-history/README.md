# @searsuite/sear-plugin-history

Provides commit-driven undo and redo for Sheet and Doc editors.

[API reference](https://searsuite.com/docs/ref/#sear-plugin-history)

## Repository

Repository: [searsuite/packages/sear-plugin-history](https://github.com/SearSuite/searsuite/tree/main/packages/sear-plugin-history).

Sheet history records the ordered transaction batch published by the owning kernel, inside the original command. The command commit context contains the command identity and optional history group. Undo and redo use the existing transaction algebra and do not consume executable plans from command lifecycle events.
