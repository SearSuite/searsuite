# @searsuite/sear-assembly-base-kernel

`createBaseBook` assembles all tables and views of one Base document. The kernel owns transactions, commands, queries, observations, plugin state and teardown. The host supplies a platform adapter. A browser presentation can attach to this same book through its public commands, queries and observations.

## History and collaboration

`HistoryPlugin` stores inverse operations for committed table, schema, record, view and cell changes. A batch produces one undo entry. Local navigation changes keep the selected table, view and collapse state independent of document edits. Read `ReadBaseHistoryStatusQuery` or subscribe to `BaseHistoryStatusObservation` for availability.

```ts
import {
  CaptureBaseSessionStateCommand,
  ReadBaseDocumentQuery,
  RedoBaseCommand,
  UndoBaseCommand,
} from '@searsuite/sear-assembly-base';

const undone = book.commands.run(UndoBaseCommand, undefined).result;
if (undone) book.commands.run(RedoBaseCommand, undefined);
const documentState = book.queries.run(ReadBaseDocumentQuery, undefined);
const sessionState = book.commands.run(CaptureBaseSessionStateCommand, undefined).result;
```

Pass the matching `documentState` and `sessionState` to restore the local stacks in a new book. An optional host-owned `collaboration` channel enables `CollaborationPlugin`. The channel transports the stable `base.document` operation family. Incoming changes rebase local history and follow the regular atomic commit path. Closing the book detaches the channel.
