import { type WorkbookCellReference } from '@searsuite/sear-domain-workbook';
import type { WorkbookFormulaStateSnapshot } from './WorkbookFormulaObservations';
import { defineWorkbookCommand } from './WorkbookCommandDefinition';

/** Result returned after recalculating workbook-level dirty formulas. */
export interface RecalculateWorkbookFormulasCommandResult {
  /** Formula cells recalculated by this command. */
  readonly recalculatedCells: readonly WorkbookCellReference[];
  /** Formula cells still dirty after the command completes. */
  readonly remainingDirtyCells: readonly WorkbookCellReference[];
}

/** Recalculates workbook-level formulas marked dirty by cross-sheet changes. */
export const RecalculateWorkbookFormulasCommand = defineWorkbookCommand<void, RecalculateWorkbookFormulasCommandResult>(
  'workbookFormula.recalculateDirty',
);

/** Rebuilds workbook formula indexes for a committed Sheet transaction. */
export const ProcessCommittedSheetFormulaTransactionCommand = defineWorkbookCommand<void, WorkbookFormulaStateSnapshot>(
  'workbookFormula.processCommittedSheetTransaction',
);

/** Synchronizes derived formula indexes after a committed Workbook document change. */
export const SynchronizeWorkbookFormulaStateCommand = defineWorkbookCommand<void | { readonly changedSheets: readonly string[] }, WorkbookFormulaStateSnapshot>(
  'workbookFormula.synchronizeDocumentState',
);

/** Recalculates formulas affected by an external service change. */
export const InvalidateWorkbookFormulaExternalServiceCommand = defineWorkbookCommand<string, { affectedCells: readonly WorkbookCellReference[] }>(
  'workbookFormula.externalService.invalidate',
);

/** Recalculates formulas affected by function registration changes. */
export const InvalidateWorkbookFormulaFunctionsCommand = defineWorkbookCommand<readonly string[], { affectedCells: readonly WorkbookCellReference[] }>(
  'workbookFormula.functions.invalidate',
);

/** Removes one workbook-owned function contribution by its registration id. */
export const UnregisterWorkbookFormulaFunctionCommand = defineWorkbookCommand<number, { registrationId: number; removed: boolean }>(
  'workbookFormula.function.unregister',
);
/** Removes one workbook-owned external formula service contribution. */
export const UnregisterWorkbookFormulaExternalServiceCommand = defineWorkbookCommand<number, { registrationId: number; removed: boolean }>(
  'workbookFormula.externalService.unregister',
);
/** Removes one workbook-owned text formula service contribution. */
export const UnregisterWorkbookFormulaTextServiceCommand = defineWorkbookCommand<number, { registrationId: number; removed: boolean }>(
  'workbookFormula.textService.unregister',
);
