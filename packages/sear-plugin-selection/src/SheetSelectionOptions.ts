import { type DataEngine } from '@searsuite/sear-domain-state';
import {
  type CellClipboardCodecRegistry,
  type SheetCellInputValidationRegistry,
} from '@searsuite/sear-domain-cell-types';
import {
  type SheetClipboardTransferRegistry,
  type SheetFormatTransferRegistry,
  type SheetInteractionReducerRegistry,
  type SheetRangeMoveRegistry,
} from '@searsuite/sear-assembly-plugin';
import { type SheetQueryRegistry } from '@searsuite/sear-assembly-commands';
import { type SheetCellMergePlugin } from '@searsuite/sear-plugin-cell-merge';
import { type Platform } from '@searsuite/sear-foundation-platform';

/** Neutral state, planning, and projection dependencies for the selection owner. */
export interface SheetSelectionOptions {
  readonly data: DataEngine;
  readonly queries: SheetQueryRegistry;
  readonly merges: Pick<SheetCellMergePlugin, 'isMergedCell'>;
  readonly rangeMoves?: SheetRangeMoveRegistry;
  readonly validation?: SheetCellInputValidationRegistry;
  readonly codecs?: CellClipboardCodecRegistry;
  readonly formats?: SheetFormatTransferRegistry;
  readonly ownerData?: SheetClipboardTransferRegistry;
  readonly interactionReducers?: SheetInteractionReducerRegistry;
  readonly platform?: Platform;
  /** Make calculated filter keys available before an entry moves to the next visible row. */
  readonly prepareFilteredNavigation?: () => void;
  readonly results?: () => undefined | {
    getFormulaResult(row: number, column: number): unknown;
    forEachFormulaResultInRange?(top: number, left: number, bottom: number, right: number,
      visit: (row: number, column: number) => void): void;
  };
  readonly projection?: SheetSelectionProjection;
}

/** Read-only projection of a selection owned by a containing editor. */
export interface SheetSelectionProjection {
  read(): {
    readonly active: import('@searsuite/sear-foundation-rect').Point | null;
    readonly navigation?: { readonly origin: import('@searsuite/sear-foundation-rect').Point; readonly cursor: import('@searsuite/sear-foundation-rect').Point };
    readonly ranges: readonly import('@searsuite/sear-assembly-commands').SheetRangeBounds[];
  };
  request(input: import('./SheetSelectionCommands').SheetSelectRangeInput): void;
}

/** Optional editor-local injection for a Sheet rendered inside another editor. */
export const SheetSelectionProjectionSymbol = Symbol('SheetSelectionProjection');
