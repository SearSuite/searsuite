import type { BaseFormulaResult } from './BaseFormulaService';
import { type SessionStateSnapshot } from '@searsuite/sear-assembly-plugin';
import { defineCommand, type HistoryStatus } from '@searsuite/sear-foundation-common';
import { defineQuery } from '@searsuite/sear-assembly-commands';
import { defineEventObservation, defineStateObservation } from '@searsuite/sear-foundation-subscription';
import { type BaseSnapshot, type BaseValue, type BaseLink } from '@searsuite/sear-domain-base';

import { OTClone, type BaseTableOTOperation } from '@searsuite/sear-domain-ot';
import type { EditorDocumentChange } from '@searsuite/sear-assembly-editor-kernel';
import type {
  createBaseTableOTOperations,
  createBaseFieldOTOperations,
  createBaseViewOTOperations,
  createBaseRecordOTOperations,
} from '@searsuite/sear-domain-ot';

/** Applies a table definition or ordering change to the book. */
export const ChangeBaseTableCommand = defineCommand<
  'base',
  { tableId: string; change: Parameters<typeof createBaseTableOTOperations>[2] },
  void
>('base.table.change');
/** Changes a field definition or its position within a table. */
export const ChangeBaseFieldCommand = defineCommand<
  'base',
  { tableId: string; fieldId: string; change: Parameters<typeof createBaseFieldOTOperations>[3] },
  void
>('base.field.change');
/** Changes a saved view or its position in table navigation. */
export const ChangeBaseViewCommand = defineCommand<
  'base',
  { tableId: string; viewId: string; change: Parameters<typeof createBaseViewOTOperations>[3] },
  void
>('base.view.change');
/** Applies a record change using stable table and record identifiers. */
export const ChangeBaseRecordCommand = defineCommand<
  'base',
  { tableId: string; recordId: string; change: Parameters<typeof createBaseRecordOTOperations>[3] },
  void
>('base.record.change');
/** Chooses an existing field as the primary field. */
export const SetBasePrimaryFieldCommand = defineCommand<'base', { tableId: string; fieldId: string }, void>(
  'base.primaryField.set',
);

/** Identifies a cell independently of record and field order. */
export interface BaseCellAddress {
  /** Table containing both record and field. */
  tableId: string;
  /** Record key within the table. */
  recordId: string;
  /** Field key within the table schema. */
  fieldId: string;
}
/** Stores a cell value or clears it when given null. */
export const SetBaseValueCommand = defineCommand<'base', BaseCellAddress & { value: BaseValue | null }, void>(
  'base.value.set',
);
/** Changes membership of one option in a multi-select cell. */
export const SetBaseOptionCommand = defineCommand<
  'base',
  BaseCellAddress & { optionId: string; selected: boolean },
  void
>('base.option.set');
/** Adds or removes a directed record link. */
export const SetBaseLinkCommand = defineCommand<'base', { link: BaseLink; linked: boolean }, void>('base.link.set');
/** A stored value, computed result, formula error or blank returned by a cell query. */
export type BaseCellResult = BaseValue | BaseFormulaResult;
/** Identifies a record within its owning table. */
export type BaseRecordAddress = Pick<BaseCellAddress, 'tableId' | 'recordId'>;
/** Reads a stored or computed value. Formula errors are typed values and blank cells return null. */
export const ReadBaseCellQuery = defineQuery<BaseCellAddress, BaseCellResult>('base.readCell');
/** Returns a detached projection keyed by stable field IDs, including formula values. */
export const ReadBaseRecordQuery = defineQuery<BaseRecordAddress, Record<string, BaseCellResult>>('base.readRecord');
/** Returns the storage snapshot, excluding local calculation results. */
export const ReadBaseDocumentQuery = defineQuery<void, BaseSnapshot>('base.readDocument');
/** Observes the durable document independently of navigation. */
export const BaseDocumentObservation = defineStateObservation<BaseSnapshot>('base.document');

/** Incremental Base document changes published after a successful Base commit. */
export type BaseChangesEvent = EditorDocumentChange<BaseTableOTOperation>;

/** Reports committed operations for incremental consumers. */
export const BaseChangesObservation = defineEventObservation<BaseChangesEvent>('base.changes', OTClone);

/** Captures local plugin sessions independently of persisted Base data. */
export const CaptureBaseSessionStateCommand = defineCommand<'base', void, SessionStateSnapshot>('base.session.capture');

/** Dispose an editor-owned function registration through the command boundary. */
export const UnregisterBaseFormulaFunctionCommand = defineCommand<'base', number, boolean>(
  'base.formula.function.unregister',
);

/** Remove a single editor-local projection override. */
export const UnregisterBaseFormulaProviderCommand = defineCommand<'base', number, void>(
  'base.formula.provider.unregister',
);

/** Replays committed owner operations as an atomic Base edit. Empty stacks return false. */
export const UndoBaseCommand = defineCommand<'base', void, boolean>('base.undo');
export const RedoBaseCommand = defineCommand<'base', void, boolean>('base.redo');
export const ReadBaseHistoryStatusQuery = defineQuery<void, HistoryStatus>('base.history.readStatus');
export const BaseHistoryStatusObservation = defineStateObservation<HistoryStatus>('base.history.status');
