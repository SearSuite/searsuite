import type { CellKey } from './CellKey';
import type { IDependencyGraph } from './IDependencyGraph';

/** Dirty the transitive closure, resolve cycles with the host policy and unlock downstream formulas. */
export function scheduleFormulaChanges(
  graph: IDependencyGraph,
  changed: CellKey[],
  publishCycles: (keys: CellKey[]) => void,
): void {
  graph.markDirty(changed);
  const keys = graph.getLastCycleKeys();
  if (!keys.length) return;
  publishCycles(keys);
  for (const key of keys) graph.markClean(key);
}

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
