import { type SheetChangesEvent } from '@searsuite/sear-assembly-sheet-kernel';
import { type WorkbookSheetDescriptor, type WorkbookSheetId } from '@searsuite/sear-domain-workbook';
import { defineEventObservation } from '@searsuite/sear-foundation-subscription';
import { type WorkbookHistoryAction } from './WorkbookTransaction';

/** One successful document publication, sequenced within the live workbook. */
export type WorkbookChangesEvent =
  | ({ readonly scope: 'sheet'; readonly sequence: number; readonly sheetId: WorkbookSheetId } & SheetChangesEvent)
  | {
      readonly scope: 'workbook';
      readonly sequence: number;
      readonly transactionId: string;
      readonly historyAction: WorkbookHistoryAction;
      /** Ordered tab descriptors around this transaction, including names, visibility and stable IDs. */
      readonly beforeSheets: readonly WorkbookSheetDescriptor[];
      readonly afterSheets: readonly WorkbookSheetDescriptor[];
      /** Added, removed or replaced sheet payloads. Retrieve their contents through the workbook export command. */
      readonly changedSheetIds: readonly WorkbookSheetId[];
      readonly metadataChanged: boolean;
    };

/** Subscribe once for committed document edits across the lifetime of a workbook. */
export const WorkbookChangesObservation = defineEventObservation<WorkbookChangesEvent>('workbook.changes');
