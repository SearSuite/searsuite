# Changelog

Changes intended for users of this repository are recorded here. See [Versioning and compatibility](VERSIONING.md) for the release policy.

## Unreleased

- Correct ambiguous month-name dates in `DATEVALUE` and return `#CALC!` when `DROP` removes all rows or columns.
- Preserve matches reached during descending approximate `MATCH` when later entries are out of order.
- Report malformed workbook table ranges as `WorkbookError` without changing workbook state.
- Changed built-in formula help category labels to English.
- Added package repository, issue tracker, and runtime metadata.
- Added contribution, support, and community guidance.

No historical release is asserted by this file.
