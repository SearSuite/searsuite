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
