import { type SheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import { type WorkbookDocumentState, type WorkbookSheetDescriptor } from '@searsuite/sear-domain-workbook';
import { defineStateObservation } from '@searsuite/sear-foundation-subscription';

/** Current workbook-owned metadata and per-sheet document payloads. */
export const WorkbookDocumentStateObservation =
  defineStateObservation<WorkbookDocumentState<SheetDocumentState>>('workbook.documentState', (value) => value);

/** Ordered sheet properties used by workbook navigation, published on document changes. */
export const WorkbookSheetListObservation = defineStateObservation<
  readonly Pick<WorkbookSheetDescriptor, 'id' | 'name' | 'hidden' | 'color'>[]
>('workbook.sheetList');
