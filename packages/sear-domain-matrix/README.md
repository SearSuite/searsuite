# @searsuite/sear-domain-matrix

Provides sparse matrices, row and column operations, dimensions, and serialization.

[API reference](https://searsuite.com/docs/ref/#sear-domain-matrix)

## Repository

Repository: [searsuite/packages/sear-domain-matrix](https://github.com/SearSuite/searsuite/tree/main/packages/sear-domain-matrix).

Use `fromRowEntries(shape, entries)` to build a sparse matrix from row-ordered input. The target matrix applies its own insertion and validation rules.

`CSRMatrixData<T>` from `@searsuite/sear-foundation-common` is the shared serialized sparse data contract. `RangeRuleMatrix<Rule>` supplies anchor storage, detached rule reads, range indexing and replacement for rule owners. Concrete matrices implement rule validation and copying. `projectMatrixStructureOperation` projects structural operations onto sparse matrices using the feature owner's own operations.

Column insertion and deletion project stored indexes through the shared grid axis geometry. `CSRMatrix.addEmptyColumns(index, count)` inserts implicit columns in a single sparse operation and is also used by `addColumn` for empty columns. It preserves the configured default, stored values and row pointers without allocating a dense axis. Doc table dimension changes and Sheet dimension transactions use these same matrix operations.
