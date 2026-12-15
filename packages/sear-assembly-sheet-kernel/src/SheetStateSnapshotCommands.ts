import { type IFormulaSourceProvider } from '@searsuite/sear-domain-formula-engine';
import { CellType } from '@searsuite/sear-domain-cell-types';
import { Pipeline } from '@searsuite/sear-assembly-plugin';
import { type PluginKey, type PluginManager } from '@searsuite/sear-assembly-plugin';
import { type Transaction } from '@searsuite/sear-domain-transaction';
import {
  defineSheetCommand,
  type SheetCommand,
  type SheetCommandBus,
  type SheetCommandContext,
  type SheetCommandResult,
} from '@searsuite/sear-assembly-commands';

import { type SheetKernel } from './SheetKernel';
import { type SheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import { requireCompleteSheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import { cloneSheetDocumentState } from '@searsuite/sear-assembly-sheet-state';

/**
 * Command result for exporting the current sheet state snapshot.
 *
 * The pipeline is intentionally empty: exporting state must not mutate OT state,
 * request rendering, or produce local effects.
 */
export interface ExportSheetStateCommandResult extends SheetCommandResult {
  /** Cloned state payload suitable for workbook persistence or sheet remounting. */
  readonly sheetState: SheetDocumentState;
}

/** Host command that exports a cloned state snapshot for the active SheetEditor. */
export const ExportSheetStateCommand = defineSheetCommand<void, ExportSheetStateCommandResult>('sheet.exportState');

/** Registers sheet state snapshot commands for the default sheet assembly. */
export function registerSheetStateSnapshotCommands(commands: SheetCommandBus, pluginManager: PluginManager, formulaSources?: IFormulaSourceProvider): void {
  commands.register(ExportSheetStateCommand, function createExportSheetStateCommand() {
    return new ExportSheetStateSnapshotCommand(pluginManager, formulaSources);
  });
}

class ExportSheetStateSnapshotCommand implements SheetCommand<ExportSheetStateCommandResult> {
  readonly #pluginManager: PluginManager;
  readonly #formulaSources: IFormulaSourceProvider | undefined;

  /** Stable command id mirrored from ExportSheetStateCommand. */
  public readonly id = ExportSheetStateCommand.id;

  /** Creates a command that reads and clones the current sheet state. */
  public constructor(pluginManager: PluginManager, formulaSources?: IFormulaSourceProvider) {
    this.#pluginManager = pluginManager;
    this.#formulaSources = formulaSources;
  }

  /** Returns the cloned sheet state without mutating editor state. */
  public execute(_context: SheetCommandContext): ExportSheetStateCommandResult {
    const sheetState = captureSheetDocumentState(this.#pluginManager);
    // Preserve the same bound source used by editing and evaluation when remounting or saving.
    if (this.#formulaSources) {
      sheetState.sheetData.forEachStored((cell, row, col) => {
        if (cell.type !== CellType.Formula) return;
        const formula = this.#formulaSources?.getFormulaSource(row, col);
        if (formula !== undefined && formula !== cell.formula)
          sheetState.sheetData.addItem(row, col, { ...cell, formula });
      });
    }
    return { pipeline: new Pipeline(this.id), sheetState };
  }
}

/** Captures owner-contributed document state after staging, without committing it. */
export function previewSheetDocumentState(
  core: SheetKernel,
  pluginManager: PluginManager,
  transactions: readonly Transaction[],
): SheetDocumentState {
  return captureSheetDocumentState(pluginManager, core.previewTransactionStates(transactions));
}

function captureSheetDocumentState(
  pluginManager: PluginManager,
  stagedStates?: ReadonlyMap<PluginKey, unknown>,
): SheetDocumentState {
  const partial = pluginManager
    .getDocumentStateContributions()
    .reduce<Partial<SheetDocumentState>>((state, registration) => {
      const pluginState = stagedStates?.has(registration.plugin.key)
        ? stagedStates.get(registration.plugin.key)
        : registration.plugin.getState();
      const captured = registration.contribution.capture(pluginState);
      return captured ? { ...state, ...captured } : state;
    }, {});
  return cloneSheetDocumentState(requireCompleteSheetDocumentState(partial, 'sheet'));
}
