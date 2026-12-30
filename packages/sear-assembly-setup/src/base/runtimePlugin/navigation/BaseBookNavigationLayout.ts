import type { BaseNavigation } from '@searsuite/sear-assembly-base';
import type { BaseBookNavigationFrame, BaseBookNavigationRow } from './BaseBookNavigationView';
import type { BaseBookViewport } from '../../BaseBookViewCommands';

export const line = 32;
export const padding = 8;

/** Flatten expanded rows once per navigation revision. Pointer and wheel work stays viewport-bounded. */
export function layoutNavigation(source: BaseNavigation) {
  const rows: BaseBookNavigationRow[] = [];
  let selected = -1;
  for (const table of source.tables) {
    const active = source.tableId === table.id;
    if (active) selected = rows.length;
    rows.push({ tableId: table.id, name: table.name, expanded: table.expanded });
    if (!table.expanded) continue;
    for (const view of table.views) {
      if (active && view.id === source.viewId) selected = rows.length;
      rows.push({ tableId: table.id, viewId: view.id, name: view.name, type: view.type });
    }
  }
  return { rows, selected, tableId: source.tableId, viewId: source.viewId };
}

type Layout = ReturnType<typeof layoutNavigation>;

export function navigationOffset(layout: Layout, height: number, offset: number, reveal: boolean): number {
  if (reveal && layout.selected >= 0) {
    const top = layout.selected * line;
    offset = Math.min(top, Math.max(offset, top + line - height));
  }
  return Math.max(0, Math.min(layout.rows.length * line - height, offset));
}

export function navigationHit(viewport: BaseBookViewport, count: number, x: number, y: number): number {
  if (!(x >= padding && x < viewport.navigationWidth - padding && y >= 0 && y < viewport.height)) return -1;
  const index = Math.floor((y + viewport.scrollTop) / line);
  return index < count ? index : -1;
}

export function navigationFrame(layout: Layout, viewport: BaseBookViewport, hover: number): BaseBookNavigationFrame {
  const { height, navigationWidth: width, scrollTop } = viewport;
  const first = Math.floor(scrollTop / line);
  const end = height ? Math.ceil((height + scrollTop) / line) : first;
  const rows = layout.rows.slice(first, end).map((row, index) => ({
    ...row,
    top: (first + index) * line - scrollTop,
    selected: first + index === layout.selected,
    hovered: first + index === hover,
    active: row.tableId === layout.tableId,
  }));
  const extent = layout.rows.length * line;
  const thumb =
    extent > height ? Math.min(height, Math.max(18, (height * height) / extent)) : 0;
  return {
    line,
    padding,
    width,
    height,
    rows,
    empty: !extent,
    ...(thumb
      ? { thumb: { top: (scrollTop * (height - thumb)) / (extent - height), height: thumb } }
      : {}),
  };
}
