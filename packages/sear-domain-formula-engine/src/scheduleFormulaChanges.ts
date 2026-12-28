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
