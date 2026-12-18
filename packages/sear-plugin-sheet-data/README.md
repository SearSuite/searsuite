# @searsuite/sear-plugin-sheet-data

State ownership, commands, read projections, structural operations and persistence for sparse Sheet cell content. Rendering and native input are supplied independently by view extensions.

`ApplySheetCellProjectionCommand` applies a value from an authoritative external document through the ordinary Sheet data transaction. It retains the previous value for inversion and validates the cell address. Ordinary cell input continues through the cell editing command and its validation.
