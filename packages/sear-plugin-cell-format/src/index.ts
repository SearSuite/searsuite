/**
 * Cell number-format state, commands, display projection, and persistence.
 *
 * @packageDocumentation
 */

export { CellFormatMatrix } from './CellFormatMatrix';
export { CellFormatMatrixError } from './CellFormatMatrixError';
export { SheetCellFormatPlugin } from './sheetPlugin/cellFormat/SheetCellFormatPlugin';
export { type SheetCellFormatPluginState } from './sheetPlugin/cellFormat/SheetCellFormatPluginState';
export {
  AdjustRangeCellFormatDecimalPlacesCommand,
  SetRangeCellFormatCommand,
  createAdjustCellFormatDecimalOperations,
  createSetRangeCellFormatOperations,
  registerSheetCellFormatCommand,
  type SheetCellFormatCommandDataSource,
  type SheetAdjustRangeCellFormatDecimalsInput,
  type SheetSetRangeCellFormatInput,
} from './sheetPlugin/cellFormat/SheetCellFormatCommands';
export { readSheetCellFormats, SheetCellFormatFieldKey } from './sheetPlugin/cellFormat/SheetCellFormatDataField';
export { ReadSheetCellFormatQuery } from './sheetPlugin/cellFormat/ReadSheetCellFormatQuery';
export { type SheetCellFormatReader } from './sheetPlugin/cellFormat/SheetCellFormatReader';
export { readSheetCellTextStyles, SheetCellTextStyleFieldKey } from './sheetPlugin/cellFormat/SheetCellTextStyleDataField';
export { SheetCellTextStylePlugin } from './sheetPlugin/cellFormat/SheetCellTextStylePlugin';
export type { SheetCellTextStyle } from '@searsuite/sear-domain-cell-types';
export { SetRangeTextWrapCommand, type SheetSetRangeTextWrapInput } from './sheetPlugin/cellFormat/SetRangeTextWrapCommand';
export { MaxSheetTextIndent, SetRangeTextIndentCommand, type SheetSetRangeTextIndentInput } from './sheetPlugin/cellFormat/SetRangeTextWrapCommand';

export { ReadSheetCellTextStyleQuery, type SheetCellTextStyleReader } from './sheetPlugin/cellFormat/ReadSheetCellTextStyleQuery';
export {
  SheetCellProtectionPlugin, SheetCellProtectionFieldKey, readSheetCellProtections,
} from './sheetPlugin/cellFormat/SheetCellProtectionPlugin';
export {
  ReadRangeCellProtectionQuery,
  SetRangeCellProtectionCommand,
  type SheetCellProtection,
  type SheetCellProtectionSelection,
  type SheetSetRangeCellProtectionInput,
} from './sheetPlugin/cellFormat/SheetCellProtectionCommands';
