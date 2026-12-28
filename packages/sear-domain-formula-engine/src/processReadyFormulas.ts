import type { CellKey } from './CellKey';
import type { IDependencyGraph } from './IDependencyGraph';

/** Keep the ready/commit/clean sequence identical for synchronous and view-prioritized hosts. */
export function processReadyFormulas(
  graph: IDependencyGraph,
  viewport: Set<CellKey>,
  limit: number,
  consume: (keys: CellKey[]) => void,
): boolean {
  const ready = graph.getNextReadyBatch(viewport, limit);
  if (!ready.length) return false;
  consume(ready);
  for (const key of ready) graph.markClean(key);
  return true;
}
