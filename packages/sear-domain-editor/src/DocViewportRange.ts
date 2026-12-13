import { SearError } from '@searsuite/sear-foundation-error';
import { type DocLayoutCache, type DocBlockLayout } from './DocLayoutCache';
import { type DocPageMap } from './DocPageMap';

/** Minimal scroll/viewport contract needed to compute a document viewport range. */
export interface DocViewportScrollSource {
  /** Returns the current scroll offset in document coordinates. */
  getState(): { readonly x: number; readonly y: number };
  /** Returns the viewport width/height. */
  getShape(): readonly [number, number];
}

/** Inclusive visible block/page range within the current document viewport. */
export interface DocViewportRange {
  /** First top-level document block index included in the buffered viewport. */
  readonly startBlock: number;
  /** Last top-level document block index included in the buffered viewport. */
  readonly endBlock: number;
  /** First page index included in the buffered viewport. */
  readonly startPage: number;
  /** Last page index included in the buffered viewport. */
  readonly endPage: number;
}

/**
 * Computes the visible document block/page range from scroll state and cached layout.
 *
 * This mirrors Sheet's viewport-range helper at the responsibility level:
 * convert viewport bounds to inclusive start/end indexes and include a one-item
 * buffer on each side. Consumers decide how to query blocks/pages or render.
 */
export function computeViewportRange(
  scrollSource: DocViewportScrollSource,
  layoutCache: DocLayoutCache,
  pageMap: DocPageMap,
  offset: { readonly x: number; readonly y: number } = { x: 0, y: 0 },
): DocViewportRange {
  const state = scrollSource.getState();
  const [, viewportHeight] = scrollSource.getShape();

  const totalBlocks = layoutCache.blockIndex?.length ?? layoutCache.blocks.length;
  const totalPages = pageMap.pageCount;
  const viewTop = state.y + offset.y;
  const viewBottom = viewTop + viewportHeight;

  let startBlock = 0;
  if (viewTop > 0 && totalBlocks > 0) {
    try {
      startBlock = getBlockIndexByDimension(layoutCache, viewTop);
      if (startBlock > 0) startBlock--;
    } catch {
      startBlock = 0;
    }
  }

  let endBlock = totalBlocks - 1;
  if (viewBottom > 0 && totalBlocks > 0) {
    try {
      endBlock = getBlockIndexByDimension(layoutCache, viewBottom);
      if (endBlock < totalBlocks - 1) endBlock++;
    } catch {
      endBlock = totalBlocks - 1;
    }
  }

  let startPage = 0;
  if (viewTop > 0 && totalPages > 0) {
    try {
      startPage = getPageIndexByDimension(pageMap, viewTop);
      if (startPage > 0) startPage--;
    } catch {
      startPage = 0;
    }
  }

  let endPage = totalPages - 1;
  if (viewBottom > 0 && totalPages > 0) {
    try {
      endPage = getPageIndexByDimension(pageMap, viewBottom);
      if (endPage < totalPages - 1) endPage++;
    } catch {
      endPage = totalPages - 1;
    }
  }
  return { startBlock, endBlock, startPage, endPage };
}

function getBlockIndexByDimension(cache: DocLayoutCache, dimension: number): number {
  if (cache.blockIndex) {
    const tree = cache.blockIndex;
    if (dimension > tree.height) throw new SearError('Doc block dimension out of bounds');
    const index = tree.findIndexAt(dimension);
    return index > 0 && tree.getByIndex(index)?.rect.y === dimension ? index - 1 : index;
  }
  const blocks = cache.blocks;
  if (!blocks.length) return -1;
  const documentBottom = getBlockBottom(blocks[blocks.length - 1]);
  if (dimension < 0 || dimension > documentBottom) throw new SearError('Doc block dimension out of bounds');

  let left = 0;
  let right = blocks.length - 1;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    getBlockBottom(blocks[mid]) < dimension ? (left = mid + 1) : (right = mid);
  }
  return left;
}

function getPageIndexByDimension(map: DocPageMap, dimension: number): number {
  if (!map.pageCount) return -1;
  const last = map.getPage(map.pageCount - 1) ?? map.pages[map.pageCount - 1];
  const documentBottom = last.rect.y + last.rect.height;
  if (dimension < 0 || dimension > documentBottom) throw new SearError('Doc page dimension out of bounds');

  let left = 0;
  let right = map.pageCount - 1;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    const page = map.getPage(mid) ?? map.pages[mid];
    page.rect.y + page.rect.height < dimension ? (left = mid + 1) : (right = mid);
  }
  return left;
}

function getBlockBottom(block: DocBlockLayout): number {
  return block.rect.y + Math.max(block.rect.height, block.flowHeight);
}
