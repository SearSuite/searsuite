# @searsuite/sear-assembly-commands

Runs Sheet, Doc and Board commands and builds the transactions they commit.

After a successful pipeline commit, Sheet and Doc commands return `success` and `execution` alongside their feature results. The execution summary contains the command ID, operations per owner, sampled operation targets and local effects. For a Sheet command with an asynchronous effect, `success` is pending (undefined) until `completion` settles. Fulfillment sets it to true and rejection sets it to false.

`SheetEditor` and `DocEditor` expose commands, queries, observations, capability readers and destruction. Ordinary query results are detached. Reader queries protect retained reader methods. Immutable queries preserve data identity after verifying that every reachable value is frozen plain data; functions, accessors, executable prototypes and mutable internal slots are rejected. Query execution and observer callbacks do not inherit command mutation authority.

Both axes use `createAxisReorderPlan` to compile a contiguous block move at an original insertion boundary into a permutation and position swaps. Sheet applies the swaps using Matrix OT; other document models can project their own nodes through the same plan. Axis move commands report `selectionHandled` when their host commits the new selection together with the structural change.

[API reference](https://searsuite.com/docs/ref/#sear-assembly-commands)

## Repository

Repository: [searsuite/packages/sear-assembly-commands](https://github.com/SearSuite/searsuite/tree/main/packages/sear-assembly-commands).

Sheet, Doc, Board and Workbook command buses share registration, execution boundaries and lifecycle notifications. Their typed command handlers retain the transaction and result contracts of their respective editors.

The Doc and Sheet command buses return feature result data and the immutable, bounded execution receipt. Pipelines, local actions, effects and history scheduling remain within command execution. Lifecycle observers receive the execution receipt only. Transaction owners consume the committed batch using the kernel lifecycle.
