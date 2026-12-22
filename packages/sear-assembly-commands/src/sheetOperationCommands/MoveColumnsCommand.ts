import { defineSheetCommand } from '../SheetCommandDefinition';
import { type SheetMoveAxisInput, type SheetMoveAxisResult } from './SheetMoveAxisInput';

/** Reorders complete columns without overwriting their neighbors. */
export const MoveColumnsCommand = defineSheetCommand<SheetMoveAxisInput, SheetMoveAxisResult>('sheet.moveColumns');
