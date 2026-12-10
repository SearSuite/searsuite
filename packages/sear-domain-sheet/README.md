# @searsuite/sear-domain-sheet

Sparse Sheet matrices, dimension and visibility projections, and read contracts shared by state owners and independent consumers. This package has no rendering or editor Core dependency.

The built-in `ReadSheetCellDataQuery` reader provides `summarizeRange(startRow, startColumn, endRow, endColumn)` for inclusive, zero-based bounds. It returns the sum of finite numbers, their count, and the count of all nonempty values. Empty strings, nulls and missing values are excluded.

Use `someStoredInRange(startRow, startColumn, endRow, endColumn, predicate)` to visit stored cells in row-major order. The scan stops when the predicate returns true.
