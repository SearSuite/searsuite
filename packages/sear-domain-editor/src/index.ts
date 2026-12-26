/**
 * Editor-local query, observation, capability, and lifecycle contracts shared by facades.
 *
 * @packageDocumentation
 */

export { ArrayIndexedSnapshot } from './ArrayIndexedSnapshot';
export {
  DocBlockLayoutDiff,
  type DocBlockLayoutDiffEntry,
  type DocBlockLayoutDiffOptions,
  type DocBlockLayoutDiffStatus,
  type DocBlockRasterReuse,
} from './DocBlockLayoutDiff';
export {
  type DocBlockRenderDebugCopy,
  type DocBlockRenderDebugRect,
  type DocBlockRenderDebugSnapshot,
  type DocBlockRenderFrameMode,
  type DocBlockRenderPolicyCandidateDebugMetrics,
} from './DocBlockRenderDebugSnapshot';
export { DocBlockIndex, type DocBlockMetrics } from './DocBlockIndex';
export { DocLayoutCache, type DocBlockLayout, type DocLayoutRect } from './DocLayoutCache';
export { DocLayoutEngine, resolveDocVerticalInset, type BlockLayoutSnapshot, type DocVerticalAlign } from './DocLayoutEngine';
export { DocPageMap, type DocPageLayout } from './DocPageMap';
export { computeViewportRange, type DocViewportRange, type DocViewportScrollSource } from './DocViewportRange';
export { DocViewportWindow } from './DocViewportWindow';
export { IndexedSnapshot } from './IndexedSnapshot';
export { SearEditor } from './SearEditor';
export { type DocChildBlockLayout } from './DocLayoutCache';
