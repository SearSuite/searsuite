import { type DocTableSelection, type DocNodeId } from '@searsuite/sear-domain-doc';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { defineDocQuery } from '@searsuite/sear-assembly-commands';
import { defineStateObservation } from '@searsuite/sear-foundation-subscription';
import { type DocVirtualLayoutSummary } from './DocViewContracts';

/** Reads the latest visual layout diagnostics without exposing cache mutation. */
export const ReadDocVirtualLayoutQuery = defineDocQuery<void, DocVirtualLayoutSummary | null>(
  'doc.view.virtualLayout.read',
);
/** Visual-only layout diagnostics; unavailable in a business-only host. */
export const DocVirtualLayoutObservation = defineStateObservation<DocVirtualLayoutSummary | null>(
  'doc.view.virtualLayout',
);

/** Reads the visible bounds of a normalized table range in host-view coordinates. */
export const ReadDocTableSelectionBoundsQuery = defineDocQuery<DocTableSelection, PositionRectProps | null>(
  'doc.view.tableSelectionBounds.read',
);

/** Reads the action-menu anchor. Axis selections are anchored to their visible header. */
export const ReadDocTableActionBoundsQuery = defineDocQuery<DocTableSelection, PositionRectProps | null>(
  'doc.view.tableActionBounds.read',
);

/** View-relative geometry of a currently materialized document block. */
export interface DocBlockBounds {
  /** Optional interactive descendants with independent block actions. */
  readonly children?: readonly DocBlockBounds[];
  /** Address of a descendant in the committed node tree. */
  readonly path?: readonly number[];
  /** View-space center of the first direct text line, excluding paragraph spacing and nested cells. */
  readonly firstLineCenterY?: number;
  readonly index: number;
  readonly id: DocNodeId;
  readonly rect: PositionRectProps;
}

/** Reads only viewport materialized block bounds for host block controls. */
export const ReadDocBlockBoundsQuery = defineDocQuery<void, readonly DocBlockBounds[]>('doc.view.blockBounds.read');
