import { defineDocCommand, defineDocImmutableQuery } from '@searsuite/sear-assembly-commands';
import { type LayoutSnapshot } from '@searsuite/sear-domain-doc';

/** Supplies derived navigation data without a dependency on a layout engine. */
export const UpdateDocNavigationSnapshotCommand = defineDocCommand<LayoutSnapshot | null>(
  'doc.navigation.updateSnapshot',
);
/** Reads the latest host-supplied navigation geometry. */
export const ReadDocNavigationSnapshotQuery = defineDocImmutableQuery<void, LayoutSnapshot | null>(
  'doc.navigation.readSnapshot',
);
