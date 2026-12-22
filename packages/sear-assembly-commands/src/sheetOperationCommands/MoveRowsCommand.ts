import { defineSheetCommand } from '../SheetCommandDefinition';
import { type SheetMoveAxisInput, type SheetMoveAxisResult } from './SheetMoveAxisInput';

/** Reorders complete rows without overwriting their neighbors. */
export const MoveRowsCommand = defineSheetCommand<SheetMoveAxisInput, SheetMoveAxisResult>('sheet.moveRows');
