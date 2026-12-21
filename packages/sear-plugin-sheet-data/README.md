# @searsuite/sear-plugin-sheet-data

State ownership, commands, read projections, structural operations and persistence for sparse Sheet cell content. Rendering and native input are supplied independently by view extensions.

`ApplySheetCellProjectionsCommand` applies the changed cell values from an authoritative external document in one Sheet data transaction. It retains the previous values for inversion and validates every cell address before committing. Ordinary cell input continues through the cell editing command and its validation.
