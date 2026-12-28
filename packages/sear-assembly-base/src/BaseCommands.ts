import type { BaseFormulaResult } from './BaseFormulaService';
import { type SessionStateSnapshot } from '@searsuite/sear-assembly-plugin';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { defineQuery } from '@searsuite/sear-assembly-commands';
import { defineEventObservation, defineStateObservation } from '@searsuite/sear-foundation-subscription';
import { type BaseSnapshot, type BaseValue, type BaseLink } from '@searsuite/sear-domain-base';

import { OTClone, type BaseTableOTOperation } from '@searsuite/sear-domain-ot';
import { type TransactionOrigin } from '@searsuite/sear-domain-transaction';
import type {
  createBaseTableOTOperations,
  createBaseFieldOTOperations,
  createBaseViewOTOperations,
  createBaseRecordOTOperations,
} from '@searsuite/sear-domain-ot';

export const ChangeBaseTableCommand = defineCommand<
  'base',
  { tableId: string; change: Parameters<typeof createBaseTableOTOperations>[2] },
  void
>('base.table.change');
export const ChangeBaseFieldCommand = defineCommand<
  'base',
  { tableId: string; fieldId: string; change: Parameters<typeof createBaseFieldOTOperations>[3] },
  void
>('base.field.change');
export const ChangeBaseViewCommand = defineCommand<
  'base',
  { tableId: string; viewId: string; change: Parameters<typeof createBaseViewOTOperations>[3] },
  void
>('base.view.change');
export const ChangeBaseRecordCommand = defineCommand<
  'base',
  { tableId: string; recordId: string; change: Parameters<typeof createBaseRecordOTOperations>[3] },
  void
>('base.record.change');
export const SetBasePrimaryFieldCommand = defineCommand<'base', { tableId: string; fieldId: string }, void>(
  'base.primaryField.set',
);

export interface BaseCellAddress {
  tableId: string;
  recordId: string;
  fieldId: string;
}
export const SetBaseValueCommand = defineCommand<'base', BaseCellAddress & { value: BaseValue | null }, void>(
  'base.value.set',
);
export const SetBaseOptionCommand = defineCommand<
  'base',
  BaseCellAddress & { optionId: string; selected: boolean },
  void
>('base.option.set');
export const SetBaseLinkCommand = defineCommand<'base', { link: BaseLink; linked: boolean }, void>('base.link.set');
export type BaseCellResult = BaseValue | BaseFormulaResult;
export type BaseRecordAddress = Pick<BaseCellAddress, 'tableId' | 'recordId'>;
/** Reads a stored or computed value. Formula errors are typed values and blank cells return null. */
export const ReadBaseCellQuery = defineQuery<BaseCellAddress, BaseCellResult>('base.readCell');
/** Returns a detached projection keyed by stable field IDs, including formula values. */
export const ReadBaseRecordQuery = defineQuery<BaseRecordAddress, Record<string, BaseCellResult>>('base.readRecord');
/** Returns the storage snapshot, excluding local calculation results. */
export const ReadBaseDocumentQuery = defineQuery<void, BaseSnapshot>('base.readDocument');
export const BaseDocumentObservation = defineStateObservation<BaseSnapshot>('base.document');

/** Incremental Base document changes published after a successful Base commit. */
export interface BaseChangesEvent {
  readonly revision: number;
  readonly origin: TransactionOrigin;
  readonly operations: readonly BaseTableOTOperation[];
}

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
