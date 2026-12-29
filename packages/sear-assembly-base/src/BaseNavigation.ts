import { OTClone } from '@searsuite/sear-domain-ot';
import type { BaseView } from '@searsuite/sear-domain-base';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { defineQuery } from '@searsuite/sear-assembly-commands';
import { defineStateObservation } from '@searsuite/sear-foundation-subscription';

/** Ordered table and view descriptors, independent of records and calculated values. */
export interface BaseNavigationTable {
  /** Stable table identifier used by navigation commands. */
  readonly id: string;
  /** Table label shown in the navigation pane. */
  readonly name: string;
  /** Views in the order defined by the table. */
  readonly views: readonly (Readonly<Pick<BaseView, 'name' | 'type'>> & { readonly id: string })[];
}

/** The current selection and expansion state belong to one BaseBook session. */
export interface BaseNavigation {
  /** Active table, or null for an empty book. */
  readonly tableId: string | null;
  /** Current view within the active table, or null when none exists. */
  readonly viewId: string | null;
  /** Ordered table descriptors with the expansion state of this session. */
  readonly tables: readonly (BaseNavigationTable & { readonly expanded: boolean })[];
}

/** Reads table and view metadata without records or session state. */
export const ReadBaseNavigationSchemaQuery = defineQuery<void, readonly BaseNavigationTable[]>(
  'base.navigation.schema',
);
/** Reads selection and expansion together with the ordered navigation schema. */
export const ReadBaseNavigationQuery = defineQuery<void, BaseNavigation>('base.navigation.read');
/** Publishes a fresh navigation projection when selection, expansion or schema changes. */
export const BaseNavigationObservation = defineStateObservation<BaseNavigation>('base.navigation', OTClone);
/** Activates a table and restores its remembered view when available. */
export const SelectBaseTableCommand = defineCommand<'base', { tableId: string }, void>('base.navigation.selectTable');
/** Activates a view by its table and view identifiers. */
export const SelectBaseViewCommand = defineCommand<'base', { tableId: string; viewId: string }, void>(
  'base.navigation.selectView',
);
/** Expands or collapses one table in the current session. */
export const ToggleBaseTableCommand = defineCommand<'base', { tableId: string }, void>('base.navigation.toggleTable');
