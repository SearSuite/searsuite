# @searsuite/sear-domain-ot

Provides operational transformation primitives for matrices, rectangles, rich documents, and Board placements.

[API reference](https://searsuite.com/docs/ref/#sear-domain-ot)

## Board OT

`BoardOT` extends `BaseOT` and applies changes to the existing `BoardNodeCollection`. Each `BoardOTOperation` addresses one stable node ID and carries validated previous and next placement values. Structural and geometry changes retain distinct intent. An absent value represents insertion or deletion. A transaction never contains embedded resource content or camera state.

`BoardTransactionOT` (`sear.board@1`) registers its codec, inverse and pair relation with the common transaction OT registry. Independent node IDs commute. Concurrent geometry changes merge by field, with `OTTransformPriority` resolving overlapping changes. Removal wins over changes to an existing node, and structural replacement takes precedence over geometry changes. Competing placements use the supplied priority. The previous value is rebased with each transformed operation, so the result remains invertible. Sequential composition validates the previous-value chain before combining changes.

## Repository

Repository: [searsuite/packages/sear-domain-ot](https://github.com/SearSuite/searsuite/tree/main/packages/sear-domain-ot).
