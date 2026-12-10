# @searsuite/sear-plugin-cell-format

Adds cell number formats, commands, display projections, and persistence. The default Sheet assembly also installs the cell typography owner for new and restored sheets. Use `readSheetCellTextStyles(dataEngine)` to read its sparse matrix of font and wrapping settings.

Use `range.setTextWrap` to set automatic text wrapping on multiple ranges in a single undoable transaction. Each range accepts zero-based `anchor` and `focus` coordinates and a boolean `wrap`. Empty cells can be prepared before typing. Later ranges take precedence on overlaps.

[API reference](https://searsuite.com/docs/ref/#sear-plugin-cell-format)

## Repository

Repository: [searsuite/packages/sear-plugin-cell-format](https://github.com/SearSuite/searsuite/tree/main/packages/sear-plugin-cell-format).
